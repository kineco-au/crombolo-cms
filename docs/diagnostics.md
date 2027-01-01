# Diagnostics in the backoffice

What the Settings section's health checks and the system information dialog
tell an administrator, and what became of Umbraco's telemetry and profiling screens, and
why each answer is the one it is. Built in story `047`. For the request trace and heap
report that `docker compose up` turns on, see [`operations.md`](operations.md); for what
the log files and the console hold, [`logging.md`](logging.md); for the log viewer,
[`stories/05_completed/040-the-log-viewer.md`](stories/05_completed/040-the-log-viewer.md).

## Health checks

Umbraco's checks are about IIS, `web.config` and HTTPS headers. None of that
exists here, so the checks are for what actually goes wrong on this kind of
site. They live in `packages/server/src/adapters/health.ts` behind the
`DiagnosticsPort` (`packages/api-management/src/ports-diagnostics.ts`), and need
the Settings section.

| Group | Check | Says |
| --- | --- | --- |
| Database | Database connection | whether the database answers, which dialect, and where (credentials left out) |
| Database | Database upgrades | framework migrations and bundle steps still to run, and a schema state ahead of or behind this node; a Warning, naming them, for a database a newer release moved on by steps that only add, which this release runs on (story 468) |
| Database | Work cut short | a change of Main whose files aren't all in place, an import, a revert of one or a restore that was stopped partway, and what finishes it: an Error until it is done (stories 952, 1097) |
| Media | Media storage | a small file written, read back and removed — on disk, S3 or Azure alike |
| E-mail | E-mail delivery | whether a provider is configured, and which features are off until one is |
| Servers | Servers | every node seen in the last minute (no `crombolo` command is one), its role, release and schema, and a warning when releases or schema files disagree |
| Servers | Outgoing changes | whether changes are reaching webhooks and the people who asked to hear of them |
| Search | Search providers | which search the back office and the site use, and whether each answers ([`search.md`](search.md)) |
| Content | Approval workflows | each workflow stage nobody could approve, its groups, and how many pages wait at it (story 229) |
| Content | Blocks | each page and Library item whose blocks its next save would refuse, with the path into its value and Umbraco's words for each problem; they keep rendering meanwhile. `crombolo content check` lists the same (story 456, [`api-contract.md`](api-contract.md), "Blocks are validated as Umbraco's are") |
| Content | Workspaces | each open workspace made before 0.94, which is neither opened nor published until `crombolo upgrade definitions` converts it; it can still be discarded; and each file whose text is lost, in a workspace, in Main's list or in a recorded change (story 529) |
| Content | Member groups | each page and media item in Main, outside the recycle bin, whose access names a member group that doesn't exist, as a rename before 0.115.0 left it; and each setting, sign-in service and route of the site's code that names one. An Error for `members.groups`, whose missing groups the site's code can't add members to. Where the live site holds the members, its groups are asked for, and a Warning says when it isn't answering (story 850). From the command line, routes are not looked at |
| Site | Routes and pages | a route in the site's code answering at an address a published page also has, which hides the page |
| Site | Site settings | each site has at most one settings page, directly below its top page |
| Site | Type files | each file of the site's definitions that would stop its next start, while it still runs: a Warning with the file and its problem, or why it would take none of them. Info where a start reads no such files (story 1285, below) |
| Site | Installing code | who may install code, code waiting for a restart, and installed extensions that cannot be used; while packages of a published change aren't installed, that the site isn't to be restarted yet, in place of the code waiting for a restart (story 1328) |

The Servers check reads `server.crombolo_version` (migration 034), written by
every node at boot and on each poll beside the schema version it already wrote.
A row from before 0.12.0 reads "of an unknown release" until that node upgrades.

**Type files** is the start's own check (`takenAtStart` in `packages/server/src/schema.ts`, asked by `nextStart`), run without changing anything, so the two can't disagree. A server that starts with `CROMBOLO_SYNC_SCHEMA_AT_BOOT=false`, or as a `web` node, reads no such files, and a broken one doesn't stop it. Where the files are in a store, the store's are checked, in a copy that is deleted afterwards.

- **It is never an error.** The site is serving, so `crombolo health` exits 0 with it, and counts it in `warnings`. `/health`, which a host asks, doesn't run the check: a host that restarted the site because of the file would take it down.
- **What it costs:** with 500 types of 12 fields and no content, about 60 ms on a site being developed and 300 ms on a hosted one, which also asks what its content would lose. With 50 types, 10 and 30 ms. It holds the lock that saves of types take, so one made meanwhile waits that long. It runs only when somebody asks for the checks.

**No check offers an action.** Each reports; the fix is a configuration change,
not something a button should do to a running site, so
`POST /health-check/execute-action` answers 400 saying so.

## Checking the content

`crombolo content check` (stories 456 and 940) asks whether what is stored agrees with itself, in a site's folder or with `--profile`, and exits 20
(`problems_found`) when it doesn't. The health checks look at the site around the content; of what is stored they say only the blocks and the files whose text
is lost. Each finding has its kind, the item, what is wrong and what to do; `-o json` has them in `findings`.

| Kind | What it is |
| --- | --- |
| `parent-gone` | an item whose parent is nowhere |
| `wrong-place` | an item whose path or level isn't below its parent's |
| `in-no-list` | an item marked as deleted outside the recycle bin, or in it and not marked, or under something that can't hold it |
| `same-place` | something that holds two pages, media items or Library items with one number in their order, so that either may come first; in a workspace, two it gives one number. At the top of a tree it is said of the first of them. `sharing` has the items |
| `version-gone` | an item marked as published, in a language or at all, with no published version; one marked as published in the recycle bin; one without one draft, or with no content |
| `field-key` | what was written in a field, kept under a key its type no longer has while it has another field of that name, which is empty; a type with two fields of one name; a workspace's field with another key than Main's |
| `type-gone` | a deleted type something is made of or composed of, and a block of a type that is nowhere |
| `area-gone` | blocks in an area their grid no longer has, where it can't be told which area they belong to |
| `reference-gone` | a picker, or a link or picture in rich text, blocks' own among them, that names something that is nowhere |
| `sign-in-page-gone` | public access whose sign-in or no-access page is in the recycle bin or is no page |
| `file-gone` | a media item whose file, as it is now in Main, isn't in the store |
| `workspace-change-gone` | an open workspace's change to something that is nowhere, an item made in a workspace that is no longer open, and the files of a workspace that is gone |
| `blocks` | a page or Library item whose blocks its next save would refuse, with each problem's path in `items` |

What is by design isn't damage: a field taken out of its type keeps what was written in it, a reference may name
something in the recycle bin, and a workspace's change to what Main has deleted is asked about when it is published. The recycle bin's top level has no
order. What a workspace made may have a number of Main's until its publish, which parts them. References and fields are read from
Main's drafts, not from earlier versions or a workspace's copies.

It reads 200 items at a time, with no lock and no transaction held between, and looks again at what it found before it says so: people go on saving.
`tests/load/content-check.bench.ts` times it.

Someone without every folder is told only of items they may open, in sections they have; types only to someone who may open everything, and a workspace's only to
its members. Items that share a place are told of only to those who may open each of them. What someone may open goes by an item's place, so an item whose own place is wrong is told to those who may open where it says it is.

**Repairs.** `--repair <name>` shows what it would change, asks (`--yes`), takes a backup as `upgrade` does, and changes that; `--dry-run` stops after showing.
Only an administrator may, or whoever has the site's folder. It is refused where more is damaged than was shown.

- `place` writes the path and level each item has by what it is under, and of all below it.
- `recycle-bin` marks as deleted what is in the recycle bin, and as not deleted what isn't. An item is left alone where it or something below it is marked as
  published, as taking the mark away could show it to visitors.
- `order` numbers all that is below what holds the items afresh, in the order they are shown now: by number, then by id. In a workspace nothing is changed:
  its publish numbers them, in the order they are shown (story `1301`), and putting them in order there chooses another. `packages/data/src/repositories/shared-places.ts` (story `1146`).

A hosted site takes the backup itself, where its server can: a SQLite file, or a Postgres database with `pg_dump` beside the server. Where it can't, the repair is
refused and nothing is changed; run it in the site's folder with `--backup-taken` once you have a backup.

## Telemetry and profiling

Both are gone, deliberately rather than missing: neither screen is vendored
([Nothing sent out](backoffice-hosting.md#nothing-sent-out)), and their
endpoints answer **410 Gone** with a problem detail saying why.

- **Telemetry** is not collected, and nothing is sent anywhere. Its three
  endpoints (`GET /telemetry`, `GET` and `POST /telemetry/level`) answer
  **410 Gone** with a problem detail saying so, rather than pretending to a
  level. The back office has no screen for it: Umbraco's consent dashboard is
  not vendored ([Nothing sent out](backoffice-hosting.md#nothing-sent-out)).
- **Profiling**: there is no profiler (Umbraco's is MiniProfiler, which is
  .NET). `GET` and `PUT /profiling/status` answer 410 Gone, and the Settings
  section has no Profiling dashboard. What one page's time went on, by component
  and lookup, is in Page tools in preview and in `crombolo content
  inspect <page> --timing` (story 804,
  [`rendering.md`](rendering.md#what-a-page-cost-to-draw)).

## Troubleshooting

`GET /server/troubleshooting` is the system information dialog's list: the
Crombolo, backoffice and Bun versions, the operating system, the mode, the node
and its role, the database and where it is, the schema, the upgrade policy, the
media store, e-mail, the log level, the time zone and the server time.

**Secrets are omitted by construction:** each line is built from a value that
holds none (a store's `description`, `describeDatabase`, which drops the
Postgres user and password), rather than by filtering a dump of the
configuration. The admin password, API keys and the Git settings are
never read.
