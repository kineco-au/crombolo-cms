# Webhooks

A webhook calls a URL when content changes, so a search index, a cache or a
build pipeline can react without polling (story `044`). A server bundle can
handle the same events in code.

## What a webhook is

A URL, the events it hears, optionally the content types it cares about, and
headers to send. It is edited in Settings → Webhooks, Umbraco's own screens,
through the Management API's webhook operations.

| Event | Raised by |
| --- | --- |
| `Crombolo.ContentSaved` | creating or saving a page |
| `Crombolo.ContentPublish` | publishing, by hand or with a workspace or change at its time |
| `Crombolo.ContentUnpublish` | unpublishing, by hand or with a workspace or change at its time |
| `Crombolo.ContentDelete` | deleting a page for good, from the bin or directly; not by emptying the bin |
| `Crombolo.ContentMovedToRecycleBin` | moving a page to the bin |
| `Crombolo.ContentMoved` | moving a page, or restoring one from the bin |
| `Crombolo.ContentCopied` | copying a page |
| `Crombolo.ContentSorted` | sorting a page's children; the key is the parent's |
| `Crombolo.ContentRolledBack` | rolling a page back to an earlier version |
| `Crombolo.ContentEmptiedRecycleBin` | emptying the pages' bin, once, with `Keys`: every page it deleted (story 440) |
| `Crombolo.MediaSave` | creating or saving a media item |
| `Crombolo.MediaDelete` | deleting a media item for good; not by emptying the bin |
| `Crombolo.MediaMoved` | moving a media item, or restoring one from the bin |
| `Crombolo.MediaMovedToRecycleBin` | moving a media item to the bin |
| `Crombolo.MediaSorted` | sorting a folder's media; the key is the folder's (Umbraco has no such event) |
| `Crombolo.MediaEmptiedRecycleBin` | emptying the media's bin, once, with `Keys` |
| `Crombolo.ElementSaved` | creating or saving a Library item |
| `Crombolo.ElementPublish` | publishing a Library item |
| `Crombolo.ElementUnpublish` | unpublishing a Library item |
| `Crombolo.ElementDelete` | deleting a Library item for good, from the bin |
| `Crombolo.ElementCopied` | copying a Library item; the key is the copy's |
| `Crombolo.ElementMoved` | moving a Library item, or restoring one from the bin |
| `Crombolo.ElementMovedToRecycleBin` | moving a Library item to the bin |
| `Crombolo.ElementEmptiedRecycleBin` | emptying the Library's bin, once, with `Keys` |
| `Crombolo.ElementRolledBack` | rolling a Library item back to an earlier version |
| `Crombolo.ApprovalSent` | a workspace sent for approval (stories 441, 676) |
| `Crombolo.ApprovalStageReached` | a stage of one of its workflows now waiting, naming it and its groups |
| `Crombolo.ApprovalApproved` | a stage of one of its workflows approved, by whom |
| `Crombolo.ApprovalSentBack` | sent back, through which workflow and from which stage, by whom; or, with no workflow, at the last approval because Main changed or its sender may no longer make it |
| `Crombolo.ApprovalWithdrawn` | withdrawn by its sender |
| `Crombolo.ApprovalSkipped` | a workflow its sender skipped as they sent it (story 671), by whom |
| `Crombolo.PublishedWithoutApproval` | published by an administrator without the approval of the workflows still waiting (story 672), by whom |
| `Crombolo.ApprovalReady` | approved by every workflow and waiting to be published, held or approved after its time (story 787), by whom the last approval was |
| `Crombolo.ApprovalFinished` | published at the last approval, by hand once approved (story 787), or with every workflow skipped, `Outcome: published` |
| `Crombolo.ApprovalStalled` | raised by nothing since story 692: it was a page's own request waiting at a stage left with nobody who could approve it (story 229) |
| `Crombolo.ChangePublished` | a person's publish finishing their change (stories 388, 395); and their unpublish, move, reorder or delete, the same way (story 411): the page's facts, and `Change: { Key, Name, By, Tool?, Needs?, Kind?, Page?, ApprovedBy?, Workflow? }` for a host to take and apply elsewhere. `By` is `person`, or `tool` for a sign-in exchanged with an actor, named in `Tool: { Id, Name }`; `Needs`, once a host reports what the served copy holds, lists each change not yet there that the page's type, template or blocks need, as `{ Key, Name, Items: [{ Kind, Alias }] }`; `Kind` says what it did: `unpublish`, `move`, `reorder`, `delete` (to the recycle bin, or for good from outside it) or `access` (who may see the page set, changed or removed straight in Main, story 460), and is absent for a publish; a delete names the page it took as `Page: { Key, Name }`, named as it was. A page with pages below it raises one, for the page acted on. A Library folder moved to the recycle bin or deleted is `Kind: delete` with its name, empty or not, and a dictionary file imported raises one for the whole file, with no `Kind` and no page, or none where it changes no word (story 1025). Emptying the recycle bin raises none. `ApprovedBy: { Key, Name }` and `Workflow` were carried by a page's own approval's change (stories 413, 593), removed by story 692. `Kind: schedule` and `Schedule`, the times a change set on a page, went with a page's own times (story 1122). A named workspace's publish raises none |
| `Crombolo.WorkspaceOpened` | a workspace opened, by name or for a staged change (story 400) |
| `Crombolo.WorkspacePublished` | a publish that closed a workspace, with `Change: { Key, Name, Needs, ApprovedBy? }`, the change it made, and `Pages` (story 783), what it did to each page: below. It is what a publish raises, and a restore from the recycle bin (story 1119) |
| `Crombolo.WorkspaceScheduled` | a workspace given a time to go live, by hand or at its request's last approval, with `GoLiveAt` (UTC); raised again when the time changes, so the last one heard is its time (story 788) |
| `Crombolo.WorkspaceUnscheduled` | its time taken off, with the `GoLiveAt` it had. One published by hand before its time raises `WorkspacePublished` alone |
| `Crombolo.WorkspaceCannotPublish` | something is in the way of a scheduled workspace, with `GoLiveAt` and `Reason`; once for each new reason. It clearing raises nothing |
| `Crombolo.WorkspaceNotPublished` | a workspace was not published at its time, with `GoLiveAt` and `Reason`. It is not tried again |
| `Crombolo.ReleaseMade` | a release was made, with the workspaces in it (story 790) |
| `Crombolo.ReleaseChanged` | it was changed: `Did` is `renamed`, `added`, `removed`, `settled` or `deleted` |
| `Crombolo.ReleaseScheduled` | it was given a time to go live, with `GoLiveAt` (UTC) and its workspaces' keys; raised again when the time changes |
| `Crombolo.ReleaseUnscheduled` | its time was taken off, with the `GoLiveAt` it had |
| `Crombolo.ReleaseCannotPublish` | something is in its way while it is scheduled, with `GoLiveAt` and `Reason`; once for each new reason |
| `Crombolo.ReleasePublished` | it was published, all of it, with its `Change`. Each workspace in it raises `WorkspacePublished` too |
| `Crombolo.ReleaseNotPublished` | it was not published at its time, with `GoLiveAt` and `Reason`. It is not tried again |
| `Crombolo.WorkspaceDiscarded` | a workspace discarded, by its owner, an administrator, or the discard of idle ones |
| `Crombolo.WorkspaceConflicted` | a write to Main that brought an item an open workspace holds into conflict with it, with `Items: [{ Kind, Key?, Path?, Name }]`: a page, media or Library item by key, a file by path. Each item is raised once until it is settled in the workspace |
| `Crombolo.CommerceProductChanged` | the shop said a product changed, with `Commerce: { Kind, Id, Handle, Tags }`, `Tags` the purge tags of the pages that read it. Sent at once, and again about 30 seconds later, when the shop has settled: purge both times. Only on a site that names a shop (story 568, [`commerce.md`](commerce.md)) |
| `Crombolo.CommerceCollectionChanged` | the same for a collection |
| `Crombolo.SiteUpgraded` | `crombolo upgrade` ran a step servers on the last release could not follow, with `Upgrade: { Release, Steps }`: every page may have changed, so purge everything a CDN holds (story 636, [`operations.md`](operations.md), "Upgrading a site on several servers") |
| `Crombolo.MemoryShort` | a server came within a tenth of its memory limit, and paused previews and the background jobs that can wait (story 699, [`operations.md`](operations.md), "When a site is short of memory") |
| `Crombolo.MemoryRecovered` | it has been well under the limit for a minute, and nothing is paused |
| `Crombolo.MemoryRestart` | still short with nothing left to give up, it is restarting itself |
| `Crombolo.MemoryRestartHeld` | it is still short and will not restart itself, as that would not help: it did so within the hour, or was short from its start. It needs a larger instance |

Each memory event is raised once for each change, by the server it is about, whichever payload the
webhook asks for: `{ Id, Memory: { Server, LimitMb, UsedMb, Paused } }`, `Id` and `Server` its node
id, `UsedMb` what it held then and `Paused` a list of `previews` and `background jobs`, or empty.
Coming close to the limit raises none.

A workspace event's payload is `{ Id, Workspace: { Key, Name, Owner, State }, By, Tool? }`
with what the event names, whichever payload the webhook asks for. `Personal`, and
`ChangePublished`'s `From: "own-workspace"`, went with the own workspace (story 670).

A release event's payload is `{ Id, Release: { Key, Name, State, Workspaces }, By, Tool?, Did?, Change?,
GoLiveAt?, Reason? }`, whichever payload the webhook asks for. `Workspaces` is the keys of the workspaces in
it, never their names, and `Reason` names none of them.

**A publish's pages** (story 783): `WorkspacePublished` names each page as Main holds it after the
publish, an entry for each thing done to it:

```json
"Pages": [
  { "Key": "…", "Name": "Prices", "Did": "published", "Cultures": ["de-DE", "en-US"] },
  { "Key": "…", "Name": "Old offer", "Did": "unpublished" }
]
```

- `Did` is `published`, `unpublished`, `changed`, `sorted`, `moved` or `deleted`.
  `changed` is a page saved and not published, or one whose rule on who may see it changed, and
  `sorted` one given another place among those beside it; each is said only when nothing else was
  done to the page;
  `deleted` is a page sent to the recycle bin or deleted for good, and is all that is said of
  it. Media, Library items, types and code are not listed: the change names those.
- Languages with the same outcome share an entry, in order; `Cultures` is left out for a page
  that does not vary by language. Up to 0.117.0 `Did` was also `scheduled`, with `PublishAt` or `UnpublishAt`: a page has no time of its own since (story 1122).
- Up to 1,000 entries, and `PagesMore`, how many more, when there are more.
- Several workspaces published together raise an event each, naming its own pages.
- A publish refused, or only rehearsed, raises nothing. An event queued before the upgrade has no
  `Pages`, and is sent as it was. The site's `events` hear a publish as before.

**What a publish needs, and who approved it** (story 1119): `Needs`, once a host reports what the
served copy holds, lists each change not yet there that something it published needs, as
`{ Key, Name, Items: [{ Kind, Alias }] }`, without the publish itself or what it brings along. It is
there and empty where there are none. It looks at the page types, element types, templates and blocks
of what was published, and not at media types or data types. `ApprovedBy: { Key, Name }` is who gave the last
approval, where a workflow covered it.

**A publish says what a direct change says** (story 1171): each page, media item and Library item a
workspace's publish makes, changes, moves, bins or deletes raises the event of its own kind, with the same
fields as one changed straight in Main. An undo held in a workspace is a publish too.
A blueprint has no events: nothing is raised when one is made, changed or deleted (story 1311).

**Every event is `Crombolo.` and Umbraco's word for it** (story 440), whatever names it: a
webhook, the site's `events` in `crombolo.config.ts`, an extension's handlers. An old name,
`Umbraco.ContentPublish` or Umbraco's `mediaMoved` among them, is refused where it is
written, naming the new one: in a webhook file at boot, in a save, in an import, in the
config at boot, and in an extension at install and by `crombolo extension check`. Webhooks
kept in the database were renamed by migration 104.

**An approval's event** is raised once for a workspace's request (story 676), whichever
payload the webhook asks for:

```json
{
  "Id": "<request>",
  "Approval": {
    "Request": "<request>",
    "Workspace": { "Key": "…", "Name": "Spring sale" },
    "Workflows": [{ "Alias": "legalReview", "Name": "Legal" }, { "Alias": "brandReview", "Name": "Brand" }],
    "Pages": [{ "Key": "…", "Name": "Privacy" }, { "Key": "…", "Name": "Banner" }],
    "Workflow": { "Alias": "legalReview", "Name": "Legal" },
    "Stage": { "Alias": "legal", "Name": "Legal review", "Groups": ["legal"] },
    "By": { "Key": "…", "Name": "Ada" },
    "At": "2026-12-20T09:30:00.000Z",
    "PublishAt": "2026-12-21T08:00:00.000Z",
    "Outcome": "published"
  }
}
```

`Workflows` is every workflow its request runs, skipped ones included; `Pages` every page it
makes, changes, publishes, takes down, moves or deletes, covered or riding along. `Workflow`
and `Stage` name the workflow and stage that took the step, where one did; `By` who took it;
`PublishAt` the time its sender chose, where they chose one; `Outcome` is on
`ApprovalFinished`; `HeldBy: { Key, Name }` who holds it once approved, where someone does
(story 787). Facts only: never a note, a comment, a rejection's note or an
administrator's reason, and nothing of the workspace's content. A webhook naming workflows,
`workflows = ["legalReview"]` in its file or its **Workflows** panel in the back office, hears
a step taken by one of them, and a step of the whole request (sent, withdrawn, published) when it
runs one of them. A webhook naming content types hears it when one of its pages is of one of
them. The publish at the last approval also raises `Crombolo.WorkspacePublished`, as any publish.

**What changed in 0.106** (story 676), for an integration reading approval events: a request is
a workspace's, so there is one event per step for the workspace rather than one per page.
`Approval.Page` and `Approval.Action` are gone from these events; read `Workspace`, `Pages` and
`Workflows`, and `Workflow` for the workflow that acted. `ApprovalFinished` says `published`
of the workspace, never `unpublished` or `scheduled`: what became of each page is in `Pages`, and
`PublishAt` says when it goes live. `ApprovalSkipped` and `PublishedWithoutApproval` are new, and
a webhook hears them only once they are among its events. A restart or a supersede no longer
raises anything for a workspace's request. `ApprovalStalled` was raised only for a page's own
request, which story 692 removed: nothing raises it now, and story 619 decides whether it goes.
An event queued before the upgrade for a page's request is still sent as it was.

**A bin emptied** raises one event, with `{ "Keys": [...] }`, every item it deleted and
everything below them, 1,000 to a delivery, each delivery carrying the same
`Webhook-Event-Id`. It raises no delete for each. **A Library event, and a bin's**, reaches
every webhook that hears it, whatever content types the webhook names. **A Library item's
event, with Crombolo's payload**, also carries `UsedBy`, the published pages that show it,
up to 1,000, and `UsedByMore` when there are more. An event is raised only when the change really
happened. Every
document write raises its event from the same place, `webhookFor` in
`@crombolo/content`, so a page published from the command line, by an approval
or by a site's own code raises what a publish in the backoffice does.

A webhook limited to some content types still hears about a deleted item whose
type can no longer be read. A missed delete is worse than an extra one.

## Where a webhook is kept

A webhook belongs to the environment it is on (story 708). It is kept in that environment's
database, and nothing the CMS moves between copies of the site carries one: not a push or a
pull, a replace, a site or schema export or import, a workspace, a change, or a publish. A
replace or a pull leaves the target's webhooks as they were. Each environment makes its own:
in the back office (**Settings → Webhooks**) or with `crombolo webhooks`, locally or through
a remote profile.

Because no copy of the site carries one, a webhook is never held by a workspace, and its
writes are never refused by a workspace-only Main or held for a workflow: making, changing or
deleting one is done straight away, as a user group with Settings may.

A header is kept in one of two ways:

- **`env:NAME`**, which names a server setting: `Authorization: 'env:CROMBOLO_WEBHOOK_SEARCH_TOKEN'`.
  It is kept as the reference, not its value, and read when a delivery is sent, so it needs
  no `CROMBOLO_SECRET_KEY`. It is shown as written. See "What a webhook may reach" for the
  settings it may name.
- **A typed-in value**, which is a secret. It is sealed with AES-256-GCM using
  `CROMBOLO_SECRET_KEY` (32+ characters), which lives only in the environment, so a
  database dump alone reveals nothing. Without that key a typed-in value is refused, the
  refusal naming the setting. A webhook whose typed-in headers a server with no key can't
  open is kept as it is: it cannot be changed there, and its deliveries fail saying why.
  Where the key is set and isn't the one they were sealed with, the deliveries say that, and
  a header typed in again takes the place of all that can't be opened (story 1267), so type
  each of them. An edit that types none is refused.

A typed-in secret never comes back from the server: the back office and the command line
see `********`, and sending that back keeps what is stored.

### From the command line

`crombolo webhooks list`, `show`, `new`, `update` and `remove` work on the running site:
the local one, or the one a `--profile` names. A secret is never given as an argument:
`--secret-header NAME` reads its value from stdin, and `--secret-env NAME=VARIABLE` from a
variable of the shell running the command. `--header NAME=env:VARIABLE` gives a reference.

```sh
crombolo webhooks new "Search index" --url https://search.example/hook \
  --event content-published --event content-deleted --content-type article \
  --header Authorization=env:CROMBOLO_WEBHOOK_SEARCH_TOKEN
echo "$TOKEN" | crombolo webhooks update "Search index" --secret-header X-Key --profile production
```

### Webhooks kept in the site's files before

Before 0.107.0 a webhook could be kept with the site's files, as `schema/webhooks/<alias>.ts`.
The upgrade (migration 151, `KeepWebhooksInTheDatabase`) moves each one into the
environment's database as it is: its key, events, content types, workflows, payload and
`env:` headers. A file whose key the database has already is left as the database has it.
An open workspace's change to such a file is taken out, and `crombolo upgrade check` names
each first.

A file left in `schema/webhooks/` afterwards is not read. `crombolo status`,
`crombolo upgrade check` and the log at start-up each name it, saying to delete it from the
repository. `webhook()` in `@crombolo/crombolo/schema` is kept, deprecated and doing
nothing, only so such a file still type-checks until it is deleted.

## What is sent

A `POST` of Umbraco's Minimal payload, the item's key: `{ "Id": "<key>" }`.
The receiver fetches what it needs, and nothing unpublished leaves the site.
Every delivery carries:

| Header | Value |
| --- | --- |
| `Webhook-Event` | the event alias |
| `Webhook-Retry-Count` | 0 on the first attempt |
| `Webhook-Id` | the webhook's key |
| `Webhook-Delivery` | this delivery's id, the same on every retry, for de-duplication |
| `Webhook-Event-Id` | the change's id, the same for every webhook it reaches (story 171) |

Umbraco's `Umb-` prefix is not used. A webhook may not set these, nor
`Content-Type` or `Host`, itself.

**Crombolo's payload.** A webhook may ask for Crombolo's payload (`--payload crombolo`) to be sent
`{ "Id": "<key>", "ContentType": "<alias>", "Ancestors": ["<parent key>", …] }`,
the ancestors nearest first (story 208). It is what a front end needs to clear
its cache for a page and every page that lists it.
- **Captured with the change,** in the same transaction, so a delete still
  names where the page was.
- **For a page in the recycle bin,** the ancestors are where it was before it
  was trashed.
- **Set from the command line:** the back office has no field for it, and keeps the
  webhook's choice when it edits it.

```sh
crombolo webhooks new "Next.js front end" --url https://www.example.com/api/crombolo/revalidate \
  --event content-published --event content-unpublished --event content-deleted \
  --payload crombolo --header X-Crombolo-Secret=env:CROMBOLO_REVALIDATE_SECRET
```

A site made with the Next.js template makes this webhook from `dev.ts` once the CMS
answers; every other environment makes its own.

## Delivery

Delivery is **at least once**, and nothing a committed change raises is lost
to a crash or a restart (story 171).

1. **The change records its event.** Every page and media change writes a row
   to `content_event` in its own transaction. The row holds the facts as they
   were when the change committed: the item, its type, and who made the
   change. A change that rolls back leaves no event, and an event never
   outlives a change that did not happen.
2. **The dispatcher turns it into deliveries.** It runs straight after the
   commit and again every 15 seconds. It picks the listening webhooks and
   bundle handlers, inserts one `webhook_delivery` row per event and webhook,
   and marks the event dispatched, all in one transaction. A crash part way
   repeats the step. The unique key on `(event_id, subscriber)` means a repeat
   queues nothing twice. Changes made from the command line wait for a running
   server's dispatcher.
3. **The delivery job sends them.** It also runs every 15 seconds, on the nodes
   that run jobs. Each row is claimed with
   `UPDATE … WHERE state = 'pending' … RETURNING`, so on a cluster exactly one
   node sends it. A claim left by a node that died is released after 15
   minutes, at the next run, and counts as one of the five attempts. A node
   whose claim was released changes nothing of it (story 964).

A delivery to the site's own code or a bundle waits for a server whose code
handles the event, as during a deploy, and fails once none has for a day. Which
code hears of an event is decided by the server that dispatches it: an event
dispatched by a server still on the old code isn't delivered to a handler only
the new code has.

A publish quickly followed by an unpublish raises both events, because each
event carries the facts from its own commit. Receivers should de-duplicate on
`Webhook-Delivery`, since a delivery whose answer was lost is sent again.

- **2xx** is delivered.
- **5xx, 408, 429, a timeout (30 s) or a network failure** is retried, at 1,
  5, 15 and 60 minutes, five attempts in all, as a site's e-mails are.
- **Any other status** is not retried: the receiver refused, and will again.
- **An `env:` setting that is not set**, or one a webhook may not send, fails
  at once and says which.
- **An address this site does not send to** fails at once, saying why, with
  nothing sent ("What a webhook may reach").

Every attempt is in the delivery log (`webhook_log`), which the backoffice
shows per webhook and for all of them. It holds the status, the request body
and the names of the headers sent, with their values masked. Of the answer it
keeps only the status, the `Content-Type` and the first 1 KB of a text body:
enough to see why a receiver refused, not enough to read a page back through
it. Nothing of a binary answer is kept, and no other header.

**Keeping and recovering.**
- Delivered rows, log entries and dispatched events are pruned after
  `CROMBOLO_EVENT_RETENTION_DAYS`, 30 by default.
- Failed deliveries and events are kept until someone acts on them:
  - `crombolo events status` shows what is waiting and what failed;
  - `crombolo events failed` says why each failed;
  - `crombolo events retry <id>` or `crombolo events retry --all` sends them
    again.
- The **Outgoing changes** health check, under Servers, warns when anything
  has failed, or when work has waited more than ten minutes.

## What a webhook may reach

Whoever may edit webhooks chooses where they go and what they send, so three
rules keep one from reading the server's secrets or its network (story 301).

- **The variables a header may name.** `env:NAME` takes a variable starting
  `CROMBOLO_WEBHOOK_`, `CROMBOLO_REVALIDATE_SECRET` (made to be sent, to a
  Next.js front end), or one the config lists:

  ```ts
  webhooks: { headerVariables: ['SEARCH_TOKEN'] }
  ```

  No other `CROMBOLO_` setting is ever sent, listed or not, and nor is anything
  else on the server: not the database password, the secret key or a client
  secret. Saving a webhook that names one is refused, saying how to allow it,
  and one stored before fails its delivery with the same words.
- **Where a delivery may go.** The host is resolved before connecting, every
  address it has is checked, and the request goes to the address that was
  checked, with the hostname kept for the `Host` header and the certificate. So
  a name cannot be pointed somewhere else between the check and the connection.
  Refused: loopback, private (10/8, 172.16/12, 192.168/16, `fc00::/7`),
  link-local (169.254/16, a cloud's metadata endpoint among them, and
  `fe80::/10`), carrier-grade NAT (100.64/10), multicast, unspecified and
  broadcast addresses, and IPv4 addresses written as IPv6. Saving checks it
  where the host already resolves; each delivery checks it again, and a refusal
  is not retried. Redirects are never followed.

  `CROMBOLO_ALLOW_PRIVATE_ADDRESSES=true` (or `allowPrivateAddresses: true` in the
  config) allows those addresses, for an intranet, or a front end beside the CMS on
  a private network. It covers a form's send-to-URL workflow and an identity
  provider's test too (story 304), and replaced `webhooks.allowPrivateAddresses`
  in 0.62. A development site (`NODE_ENV` other than `production`) allows them
  unless it says `false`, since its receivers, such as the Next.js template's at
  `localhost:3000`, are usually on the same machine.
- **What is kept of the answer:** the status, `Content-Type` and 1 KB of text,
  as above.

A bundle's handlers reach the outside through the `fetch` they are given, held
to the same address rule.

## A bundle's handlers

A server bundle declares handlers by event alias:

```ts
export const hooks = (): ServerBundle => ({
  id: 'acme-hooks', section: 'settings', capabilities: [], routes: [],
  events: {
    'Crombolo.ContentPublish': async ({ payload, attempt, fetch, log, signal }) => {
      await fetch('https://cdn.example/purge', { method: 'POST', body: payload.Id })
      return { ok: true }        // or { ok: false, error, retry }
    },
  },
})
```

Each event reaches each handler through the same queue as a webhook: once per
cluster, after the change, with the same retries, and in the delivery log
under `bundle:<id>`. A throw counts as a failure worth retrying. A handler is
given the event, the payload, the attempt number, `fetch`, a log named for the
bundle and a signal that aborts after 30 seconds. It never gets the database.
A bundle naming an event this site does not raise refuses the boot, by name.

The site's own code handles events with `events` in its config instead, each run as a site job
with its tables and `site()` ([`rendering.md`](rendering.md), "Content events"). It is delivered
from the same queue, as the subscriber `site`.
