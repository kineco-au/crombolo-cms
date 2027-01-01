# Audit log

The audit log records **who did what, when and from where**: every change made
through the backoffice, every sign-in and failed sign-in, and what the command
line and scheduled publishing changed. It lives in one table, `audit_entry`
(migration 033), on both dialects. Story
[`083`](stories/05_completed/083-audit-log.md).

An entry is only ever added, read or aged out. No endpoint edits or deletes one.

## What an entry holds

| Column | |
| --- | --- |
| `occurred_at` | when |
| `category` | `content`, `media`, `member`, `schema`, `settings`, `user`, `permission`, `sign-in`, `system` |
| `action` | what was done: `Create`, `Save`, `Publish`, `Trash`, `DeleteVersion`, `SetUserGroups`, `SignInFailed`… |
| `user_key`, `user_name` | who; the name is copied in, so the entry still reads after the user is deleted |
| `entity_type`, `entity_key`, `entity_name` | what it was done to, named the same way |
| `source` | `request`, `cli` or `job` |
| `ip_address`, `forwarded_for` | where from (see below) |
| `detail` | anything more: the groups a user was given, why a sign-in failed |

**From where.** `ip_address` is the peer that connected to the server, which
is the proxy when there is one. `forwarded_for` is the request's
`X-Forwarded-For` header, kept apart because any client can send it. Behind a
proxy that sets the header, `forwarded_for` holds the real client. Without one,
`forwarded_for` is only a claim. The dashboard shows the forwarded client when
there is one, and the connecting address on hover.

## Where entries come from

**Document writes** (story 170). Every change to a page goes through the
document operations in `@crombolo/content`, whoever started it: the backoffice,
the command line, scheduled publishing, an approved request or a form's
workflow. The operation hands its event and its actor to an event sink, and
`createContentEventSink` (`packages/server/src/content-events.ts`) writes the
entry from `auditEntryFor`. So a page published from the command line is
recorded exactly as one published in the backoffice, apart from who did it and
the `source`. The router leaves these operations out (`DOCUMENT_WRITE_OPERATIONS`
in `packages/api-management/src/document-writes.ts`), so nothing is recorded
twice.

**Media writes** (story 165) go the same way, through the media operations:
`createMediaEventSink` writes the entry from `mediaAuditEntryFor`, with the same
actors and sources as the table below. The router leaves them out too
(`MEDIA_WRITE_OPERATIONS`).

**Library writes** (story 361) too, through the Library operations:
`createElementEventSink` writes the entry from `elementAuditEntryFor`, `content` /
`Element` or `ElementFolder` with the action names the router used to derive
(`Create`, `Save`, `CreateAndPublish`, `SaveAndPublish`, `Publish`, `Unpublish`,
`Copy` against the original, `Move`, `Trash`). The router leaves them out
(`ELEMENT_WRITE_OPERATIONS`).

**What was moved from where** (story 1067): a `Move` entry ends in the key of what the item was in, which only the pages edited since a time are
judged by (`movedFrom` on the entry, `withFrom` in `packages/data/src/repositories/binned-from.ts`). Nobody who reads the log is given it, as they may
not open what it names: `AuditLog` takes it off, and so does whatever else reads `detail` from the table.

**Times.** A page's own times went with story 1122. Entries from before are kept: *Schedule cleared* and *Unpublishing scheduled* on a `Schedule` entry, and `The schedule` as who
published. The change made of each at the upgrade is a `Scheduled` entry, whose detail names the item and the time.

| Actor | `user_name` | `source` | `detail` |
| --- | --- | --- | --- |
| a backoffice user | the user | `request` | — |
| the command line | `CROMBOLO_ACTOR`, else the account that ran it | `cli` | — |
| an administrator publishing without approval (story 672) | the administrator | as they came | `Without the approval of "<workflow>": <reason>` |
| an approved request | the approver | `request` | `Approved through "<workflow>"` |
| a publisher who skipped a workflow in Main (story 671) | the person | `request` or `cli` | `Skipped "<workflow>"` |

A workspace's skip (story 671) is a `Workspace` entry, `Skipped approval`, *Skipped
"<workflow>" for "<workspace>"*, by its sender; one whose every workflow was skipped publishes as
`Published` rather than `Published on approval`.

Before 0.111.0 publishing a workspace was `Merge`, `Merged`, `Merged on approval` or `Merged
without approval` (story 794), and before 0.114.0 *Personal details shown* was `Hidden columns shown`
(story 855). Those entries stay as written, and the filter finds both by either name.

*Personal details shown* is a `Table` entry for each read that showed someone the personal details in
the site's own tables, or in a change that carries their rows: who, which columns, and how many rows.

**The Management API router.** Every successful change through the contract
(a 2xx answer to a `POST`, `PUT`, `PATCH` or `DELETE`) writes one entry, in
`ManagementApiRouter.dispatch`. Page and media writes are the exception, above. The mapping from operation to entry is
`auditPlanFor` (`packages/api-management/src/audit.ts`). It is derived from the
operation's name, as server events are: `PutDocumentByIdPublish` is `Publish`
on a `Document`, in `content`. Exceptions are listed by name. A test walks the
whole contract, so every operation that writes is either mapped or listed in
`NOT_AUDITED`. That list holds the writes nobody answers for: validation,
previews, temporary uploads, a user's own UI state.

- **Names are copied in.** For a delete or a trash, the item is named before
  the handler runs, while it still exists.
- **In a workspace, an item is named by what it is called there** (story 1276): a type, data type,
  language or dictionary item that only the workspace has, or has renamed. The name comes from
  the port the request itself is answered by (`itemNames`, `packages/server/src/adapters/audit-names.ts`).
  A template is named so in Main too, as its key is in no table. Entries written before 0.118.0 keep
  what they have: an item made in a workspace, and any template, shows its key.
- **A version is filed under its item.** A rollback names a version, but its
  entry belongs to the page the version is of.
- **Bulk operations write one entry per item.** Deleting three users writes
  three entries, read from the request body.
- **Related items go in the detail.** A user created or saved with groups, or
  a group given users, lists them in `detail` (`Groups: Editors`).
- **Anonymous writes record their user.** A password reset by e-mailed link,
  or an accepted invitation, names the user it was for as the one who acted.

**A refused change to how someone signs in** (story 857) is `SignInChangeRefused` on a `User`, in
`user`: who tried, whose account, and what was tried in `detail`. The user ports write it, so the
back office, the command line and another copy of the site are recorded alike.

**Crombolo's own endpoints.** These are the schema import, source control,
search and sharing settings, bundles and forms, which the contract does not
cover. A successful write to any `<backoffice>/crombolo/api/…` path writes an
entry from `pluginAuditPlan` (`packages/server/src/adapters/audit.ts`). A host
token (story 178) is the exception: issuing one changes nothing, so it is a log
line rather than an entry. So are the endpoints that write a fuller entry of their
own, which would otherwise be recorded twice: bundle installs and removals (story
194), e-mail settings (story 340), and schema uploads, approvals and discards
(story 342), each naming the files it changed.

**Viewing as a group** (story 314). An administrator starting to view the
back office as user groups writes `Started viewing as`, the groups in its
detail, and switching back writes `Switched back` (`from viewing as Editors`),
both in `permission`, against the administrator. A view that ends by itself
after the hour writes nothing. While it is on, every entry the administrator's
session writes, whichever of the paths above writes it, has `while viewing as
Editors, Writers` added to its detail. That comes from the request's audit
context (`withAuditContext` in `packages/data/src/audit.ts`), which the server
opens around each request and fills in once it knows who is asking, so no
caller adds it itself.

**Sign-ins** (`packages/auth`). The auth routes report the following through
`onAudit`:

- every successful sign-in, including an API user's client-credentials grant;
- every failed one: a wrong password, an unknown login, or a locked or
  disabled account;
- the lockout itself;
- every sign-out.

A failed sign-in that names nobody records the login that was tried. That is
what Umbraco records too, and it is how a run of guesses shows up. The service
tells the routes which user a refusal concerns, but only the routes see it. The
sign-in page still learns nothing beyond the status it always got.

**The command line.** Each command that changes the environment writes one
entry after it succeeds:

- `types sync` and `types purge`
- `site apply` and `site revert`
- `extension purge`
- `dictionary import`
- the `domains` writes
- `upgrade` and `upgrade check --fix`
- `maintenance pause` and `maintenance resume`
- `admin reset-password`
- `recycle-bin empty`, which also records each page it deletes as a document write

`content publish` and `content unpublish` record one entry per page, as document
writes.

**Pausing editing over HTTP** (story 409) writes the same `PauseEditing` and
`ResumeEditing` entries (`system`) as `maintenance pause` and `resume`, naming the caller,
the reason and when the pause ends. A resume when nothing is paused writes none, nor
does a pause that ends by its time.

The user recorded is the account that ran the command, or `CROMBOLO_ACTOR`
when a pipeline names who it is acting for. The detail is the command without
its arguments, because an argument can be a password.

**What is not recorded.** These are left out:

- reads;
- failed changes (a 4xx or 5xx answer);
- a value migration run inside `upgrade`, which is recorded as the upgrade;
- members signing in to the public site, which are visitors rather than
  editors.

An extension's own calls are in the activity view (story 327, [`extensions.md`](extensions.md),
"Watching one"): its reads, requests out, its own tables' rows and what its grant refused,
which the audit log does not hold. A write it makes through the API is in both, the audit
entry naming "<Extension>, for <person>" (story 325).

## When an entry is written

**Page and media writes commit their entry with the change** (stories 171 and
165). The entry is written inside the change's own transaction, so a page or
media change without its entry cannot happen. If the entry cannot be written,
the change fails with it, because both live in the same database. A media
entry reads as it always has: category `media`, the same actions. So does one made in a
workspace or by its publish, and a Library item's names an `Element` (story 1165). Until 0.118.0
those two named media a `Document` in category `content`, and a publish a Library item too: entries
written then are left as they are.

**Everything else is written after the change** it records has been
committed. That covers people, settings, sign-ins and the command line's own
entries. If writing it fails, the failure is logged and the response
goes out as it would have. Failing the request would tell the editor the change
did not happen when it did.

## Reading it

**An item's Info tab** (media and blueprints; a page's and a Library item's history is
their History tab since story 592, which lists the same entries among its versions) uses
Umbraco's `GET …/{id}/audit-log`, answered from the log (`handlers/audit-log.ts`). Actions
map to Umbraco's `AuditTypeModel`:

| Actions | Shown as |
| --- | --- |
| `Create` | `New` |
| `Trash`, `Restore` | `Move`, with a comment |
| `SetPublicAccess` | `PublicAccess` |
| anything without an Umbraco equivalent | `Custom`, with the action as the comment |

The log starts empty when migration 033 runs. Existing history was not copied
in. For the time before the log began, an item's versions stand in for its
entries, as they did before there was a log. Those are its saves, publishes and
rollbacks with who made them. The cut-over is when migration 033 was applied,
read from `migration_history`. Stand-ins age out under the same retention as
entries. Version cleanup can still remove them earlier, as it always could.

**The Audit log dashboard** in Settings
(`packages/backoffice-host/plugin/audit-dashboard.js`) lists every entry, newest
first. It filters by person, by kind (the category), by words in the item's or
person's name, and by date. It reads
`GET <backoffice>/crombolo/api/audit` and `GET …/audit/users`, which answer
only users with the Settings section. The dashboard names who signed in from
where, and every change made, so it is gated as the Settings screens are. Any
other method on those paths answers 405.

Umbraco's current Management API has no per-user audit operation (the
`/audit-log` endpoints of older versions are gone). So "what did this person
do" is the dashboard's *Who* filter, or `crombolo audit list --user`.

**From the command line** (story 156), for an auditor or a log store:

- **`crombolo audit list`** pages newest first. `-o json` answers
  `{ items, next, truncated }`, and `--before <next>` gets the page after.
- **`crombolo audit stream`** prints NDJSON, one entry per line, oldest first.
  `--after <id>` carries on after an entry, and `--follow` keeps reading every
  `--interval` seconds until it is stopped (SIGINT or SIGTERM, exit 0).
- **Filters:** both take `--since`, `--until`, `--category`, `--action`,
  `--entity` and `--user`. `--user` takes an e-mail address, login or key, and
  a login with no account finds the failed sign-ins that tried it.
- **Records:** an entry has the dashboard's shape (`auditRecord` in
  `packages/data/src/audit.ts`): `id`, `occurredAt`, `category`, `action`,
  `source`, `user`, `item`, `ipAddress`, `forwardedFor`, `detail` and `actor`.
  `actor` is `{ id, name }` for an entry a host's tool wrote for a person through
  an exchanged token (story 366), and null otherwise.

**Reading writes nothing.** The commands open the database through
`connect({ readOnly: true })`: SQLite read-only, and only a file that already
exists; Postgres in read-only transactions, creating no extension. They write
no audit entry of their own.

**A hosted site** is read with `--profile <name>` (and `--env`), through the
remote protocol's `audit` capability (`remote-protocol.md`). It asks for the
Settings section, as the dashboard does.

**Following is by id.**
- **What a follower misses:** an id is given as an entry is written, but on
  Postgres the write commits with its transaction. An entry written inside a
  long transaction (a big import, say) can commit after newer ones, and a
  follower that has already passed its id never prints it. SQLite commits in
  id order and is not affected. This was the chosen trade-off (story 156); a
  shipper that cannot accept it re-reads a window behind its cursor.
- **Retention:** entries are deleted after the retention below, so a log that
  must be kept longer is streamed out first. A cursor older than anything kept
  sets `truncated`, and `stream` warns on stderr.

## Retention

`CROMBOLO_AUDIT_RETENTION_DAYS` (default `365`) is how long an entry is kept.
An hourly job (`runAuditRetention` in `packages/server/src/jobs.ts`) deletes
older entries, on every node that runs jobs. The delete is idempotent, so
several nodes doing it is harmless. `0` keeps everything.

A year is the default because without one, a stream of failed sign-ins (one
entry each) would grow the table without bound. It is still long enough to
answer for a change made last season. Umbraco's own item log is scrubbed after
a day by default, which is too short to be an audit trail.
