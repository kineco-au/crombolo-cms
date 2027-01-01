# Architecture

## The model

Crombolo in six sentences. Everything below rests on them.

1. **Main is the live site. The only way to change it is to publish a workspace.**
2. **A workspace is the site with a set of edits on top:** to pages, media, types, templates or code. Only those edits are held back.
3. **Publishing applies all of a workspace's edits together, or none of them.**
4. **If Main has changed the same thing since, you resolve that first.**
5. **Once published, it's a change.** It's listed, and can be reverted as a whole.
6. **Settings, such as users, languages and hostnames, are set directly and apply at once.** They're in no workspace and no change, and they stay on this site.

In 0.118.0 a few acts in Main, such as taking a page down, still make a change with no workspace. The proposal
[a model in six sentences](proposals/a-model-in-six-sentences.md), accepted for 0.119.0, ends that.

## Repo layout

```
crombolo/
├── docs/
├── packages/
│   ├── crombolo/                 # the package a site installs: crombolo() + the CLI
│   ├── server/                   # composition root: config, ports, adapters, createServer
│   ├── core/                     # domain: entities, services, notifications — no I/O
│   ├── contracts/                # OpenApi.json + generated types
│   ├── data/                     # dialect seam: schema, migrations, repositories
│   ├── content/                  # document writes: actors, permissions, approvals, events
│   ├── auth/                     # OAuth2 server, token store, cookies, providers
│   ├── api-management/           # <backOfficePath>/management/api/v1/** handlers
│   ├── api-delivery/             # /crombolo/delivery/api/v2/** over the published cache
│   ├── backoffice-host/          # SPA shell, importmap, static assets, manifests
│   ├── schema/                   # schema-as-code: model, parser, validator, writer, sync
│   ├── backoffice-dist/          # the built backoffice (dist/ generated, upstream-static/ committed)
│   ├── render/                   # TSX renderer, published cache, front-end routing
│   ├── transfer/                 # content bundles: export, check, import
│   ├── cli/                      # the crombolo command
│   └── …                         # 24 in all: each one's line is in development.md, "Structure"
├── apps/site/                    # the reference site: config, server.ts, components/, schema/
├── sites/                        # the demo sites, and the templates made from them
├── scripts/
└── tests/
```

Bun workspaces. Every package is `@crombolo/<name>` with an `exports` map and its
dependencies declared as `workspace:*`; the umbrella `@crombolo/crombolo` depends on every
package a site runs on, and the opt-in bundles, connectors and front-end packages are
installed on their own. There are no tsconfig `paths` — resolution is ordinary package resolution,
which is what makes the packages consumable outside this repo.

## Dependency rules

- `core` depends only on `common` and `marked`: the domain's types, notifications and
  paging, with no I/O; the rules for writes are in `content`
- `data` implements `core`'s repository interfaces and is the only package that
  knows SQL exists
- `content` depends on `core` and `data` only — never on a transport. It holds
  every page and media write and the rules each follows (below)
- `api-management` depends on `core`, never on `data`. From `content` it imports
  values only through `@crombolo/content/rules` (actors, permission tables, event
  mappings), which reaches no database; the operations themselves are handed to
  it as a port
- `api-delivery` depends on `core`, `contracts` and `render`, never on `data`: it
  reads the published cache, and the server hands it the member and protection
  lookups it needs
- `render` depends on `core` and a content source interface; it never queries drafts.
  It also depends on `@types/react`, for types only: each tag's attributes are
  React's, adapted (`jsx-attributes.ts`), and nothing of React runs. A site
  installs it with `@crombolo/crombolo`, and the view editor is served it (with `csstype`)
- `transfer` depends on `core` and `data`, mirroring `schema`: it owns the bundle
  format and reads content through the repositories rather than any SQL of its own
- `auth` owns identity and tokens; the API packages receive a resolved principal
- `cli` depends on `server` for the site operations it drives and owns no rules of
  its own; `@crombolo/crombolo` depends on `cli` only to expose the bin, so a site that
  never shells out still gets the same binary
- composition happens in `server` (`createServer`, `createWorker`), which the CLI and a
  site's `server.ts` call

## Content writes

Every change to a page — create, save, publish, unpublish, publish a
branch, trash, delete, empty the bin, restore, move, copy, sort, roll back,
domains and public access — is a method on `DocumentOperations`
(`packages/content/src/operations.ts`, story 170). The backoffice handlers, the
command line, approvals and a site's own code all call it, so
the rules do not depend on what started the change.

- **An actor is passed to every operation.** A `user` is checked against their
  permissions, start nodes, languages and property writes, and gated by
  approvals. An `operator` (the command line) is not checked — they hold the
  database — but approvals still apply unless they say `skipApproval`, which is
  recorded. `system` (an approved request, a form) acts on what
  was already decided: no checks, no gate.
- **One change is one transaction.** `DocumentRepository.atomically` takes the
  tree lock and a transaction; create-and-publish, save-and-publish,
  publishing several pages, and moving or trashing several (`moveMany`,
  `trashMany`, story 165) either all happen or none do. A selection is
  checked whole first, and a refusal lists each item and its reasons
  (`blocked`); `dryRun` stops after the checks.
- **An item goes only where its parent's type allows it** (story 165). Create,
  move, copy and a restore to a chosen place refuse a type the parent (or, at
  the top level, the root) does not allow, for a user and an operator alike;
  the system is exempt, since it carries out what was already decided. Before
  this, only the backoffice's pickers held to it. The rule is one function,
  `ContentTypeRepository.placementRefusal`, which `crombolo content new` and a
  workspace's publish (each page it makes or moves, against Main's definitions
  as the publish leaves them) apply too. `site apply`, from a bundle or a site's
  content files, writes through the repository and is not checked.
- **A page's name beside others** (story `739`). A page made, renamed, moved, restored from
  the recycle bin or rolled back to another name, where a page at the same place has that name,
  takes a free one, "Team (1)", as a copy does, whatever the case of either. The rule is
  `page-names.ts` in `@crombolo/data`, kept by `DocumentRepository` on every write, so nothing
  that writes a page goes round it; `keepNames` leaves names as given, for what has settled them
  already: a staged change, a publish and an import. A name is beside others in its own language,
  and a page in no language is beside every language's. A save that leaves a name alone never
  changes it, nor does a sort or a publish. In a workspace the pages beside it are Main's as the
  workspace has them, and its own. A page moved while live, with nothing unpublished, has its new
  name published with it, where the person moving it may publish it; otherwise the name is a
  draft's. Media, Library items and blueprints keep their names. The operation answers the names
  not free in `named`, and says so in `warnings`: a toast in the back office
  (`Umb-Notifications`), a line on the command line.
- **A refusal is a value**, not an exception: `notFound`, `forbidden`,
  `needsApproval`, `invalid`, `conflict`, `blocked`, `validation`, `stale` or
  `revisionRequired`, with the status a transport would answer and the reason
  in words. Each transport turns it into its own shape — a problem-details
  response, a CLI error.
- **A user writes from a revision** (story 172). `save`, `saveAndPublish`,
  `publish` and `rollback` take the revision the user's copy was read at, and
  the repository compares it after taking the tree lock. A user's draft-
  replacing write needs one; the operator and the system act on the page as it
  stands. The HTTP shape is `ETag` / `If-Match` (`api-contract.md`).
- **What happened is an event**, recorded through an `EventSink` inside the
  change's transaction (`record`), with what only a running server does after
  the commit (`afterCommit`). The event goes to the audit log and the outbox
  in that same transaction (story 171). The
  mappings from event to audit entry, webhook, change notification and live
  backoffice event are pure functions in `content`; the server's sink
  (`packages/server/src/content-events.ts`) does the writing. The command line
  wires the same sink without the live part (`siteDocumentOperations`). The
  Management API router skips its own derivation for these operations
  (`DOCUMENT_WRITE_OPERATIONS`), so nothing is announced twice.
- **Media writes have their own operations** (`MediaOperations`,
  `packages/content/src/media-operations.ts`, story 165): create, save, trash,
  delete, empty the bin, restore, move and sort, with the same actors, the same
  placement rule and one transaction holding the change, its audit entry, its
  webhook event and the cache instruction. A user needs the group-wide media
  verb within their media start nodes. A deleted item's files go once its rows
  have. The media port keeps the reads; the router still raises media's live
  events and skips only its audit entry (`MEDIA_WRITE_OPERATIONS`). The command
  line wires them with `siteMediaOperations`.
- **Library writes have their own operations** (`ElementOperations`,
  `packages/content/src/element-operations.ts`, story 361): create, save,
  create-and-publish, save-and-publish, publish, unpublish, copy, move and trash
  an element, and make, rename, move and trash a folder. A user needs the
  Library verbs each write names (`ELEMENT_VERBS` in `policy.ts`), held
  group-wide in the groups' fallback permissions, within the user's Library
  folder (`withinLibrary`, story 635): where the write acts and where it puts
  things, the top level and the bin needing the whole Library. The
  Management API's `ELEMENT_RULES` reads the same table, with the places each
  operation names. The Library has no
  approvals. The tree lock, then one transaction holding the change, its audit
  entry (`content` / `Element` or `ElementFolder`, the back office's action
  names) and the cache instruction. The elements adapter
  (`server/adapters/elements.ts`) is the storage beneath them, and keeps the
  menu alias rule; the router skips only its audit entry
  (`ELEMENT_WRITE_OPERATIONS`). The command line wires them with
  `siteElementOperations`, its cache instructions said to be from `cli:<node>`.
- file I/O a save needs (placing uploads) reaches the repository as a
  _value intake_ the server supplies, so `data` stays free of the file system
- image processing adds no dependency: Bun's `Image` resizes and encodes, and
  crops and padding go through a small PNG codec in `server/imaging.ts`

## Server composition

One Bun `serve()` with an ordered router:

Requests on `<backOfficePath>/management/api/…`, `/crombolo/delivery/api/…`
and the two hubs under the back office are first routed as the contract names
them (`contractPathFor`), so the table below is written in those terms.

`route()` in `packages/server/src/server.ts`, in order:

| Order | Prefix | Handled by |
| --- | --- | --- |
| 1 | `/health` | the node's health, for a load balancer |
| 2 | `/umbraco/delivery/api/*` | `api-delivery`, wherever the site is served ([`delivery-api.md`](delivery-api.md)); on a closed site, its key or a user |
| 3 | the remote protocol (story `107`) | where the back office is served |
| 4 | `/umbraco/backoffice/*`, `/umbraco/login/*`, `/packages/*`, `/umbraco`, the Management API and `…/security/back-office/*` | `backoffice-host`, `api-management` and `auth`, on nodes that serve the back office |
| 5 | a closed site's check (`siteAccess: 'users'`, story `446`) | refuses all but its users, a preview link and Main's way in; the shop's signed notices pass (story `580`) |
| 6 | `*` | the site: members, server actions, the shop's notices, routes, then `render` |

## Contract-first handlers

`packages/contracts/OpenApi.json` is vendored, and types are generated from it with the
same generator the client uses. Handlers are registered in a typed route table
keyed by `operationId`:

- an operation present in the spec with no handler is a **compile-time** gap
  (it resolves to a `501` stub that the coverage report counts)
- a handler whose response shape drifts from the schema is a **type error**
- in test mode every response is validated against its schema at runtime

`bun run coverage:api` emits `docs/api-coverage.md` — implemented vs. total
operations per area — and fails if an implemented operation regresses. The suite
fails on any `501` that is neither a deliberate divergence nor planned in a story
(`tests/contract-rest.test.ts`).

## Cross-cutting infrastructure

- **The content checkpoint** (story 174): one counter, moved inside every
  transaction that changes published content, so its order is the commit
  order. Each published cache snapshot is read in one read snapshot and
  labelled with the checkpoint it holds. Nodes compare it with the latest
  committed one to know they are behind (`rendering.md`, "Freshness").
- **Two caches** (story 197): the page snapshot (`PublishedCache`) holds pages,
  elements, domains, the dictionary and redirects, rebuilt whole when one of
  them changes. Media is held apart in `MediaCache`, the items used most
  recently within a memory budget, filled by indexed lookups and dropped item
  by item. A media change names its items in its cache instruction and leaves
  the page snapshot alone; a page change leaves the media cache alone; a server
  that missed changes empties the media cache. Values that can name media are
  read asynchronously (`rendering.md`, "The media cache").
- **The event outbox** (story 171): a page or media change records what it
  announces in `content_event`, inside its own transaction.
  `createContentDispatcher` (`server/src/content-dispatch.ts`) turns each event
  into webhook deliveries and change notifications, then marks it dispatched,
  in one transaction. The queues' unique keys make a repeat harmless. Cache
  instructions are a separate broadcast log that every node reads. They are
  written in the same transactions and pruned after a day.
- **Lock abstraction** (`data/locks`): named write locks around content-tree
  mutation. SQLite → WAL plus an in-process queue for each; Postgres → an in-process
  queue in front of a transaction-scoped advisory lock. Every document, media
  and member write takes its tree's lock (content, media, member), as every
  Umbraco content-service write does, and reads the node it acts on inside it.
  Waiters queue in-process, so a node keeps at most one pooled connection
  blocked on each advisory lock; without that, a pool full of waiters left the
  holder no connection to work on. A wait is bounded by
  `CROMBOLO_LOCK_TIMEOUT_SECONDS` (15s) both in-process and as Postgres's
  `lock_timeout`; a deadlock outside any enclosing transaction is retried once.
  Contention that outlasts that (`data/busy`) is answered by the Management API
  as 503 with `Retry-After`, never a 500, and by the command line as a
  retryable `conflict`. Story `081`; the load test is
  described in `testing.md`. A SQLite transaction begins `IMMEDIATE`, taking
  the file's write lock (waited for up to the same bound) before its first read:
  a command line beside a running site is a second process on the file, and a
  deferred transaction that read first failed its first write at once, with no
  wait, whenever the other process had committed in between.
- **One queue for SQLite** (story 1263, `data/connection-queue`). SQLite has one connection, and what is asked of it while
  a transaction is open would be done inside that transaction, and undone with it. So a transaction has the connection
  from its beginning to its end. What another request asks waits, in the order asked; what the transaction's own chain
  asks goes on, by whichever handle, as `ambient` knows it. A statement with no transaction open waits for nothing.
  - There is one queue and not two: a query builder is given an adapter that leaves the order to the connection, as
    Kysely's own lets one statement of a builder through at a time, and the two could each hold what the other waits for.
    `tests/query-builders.test.ts` refuses another.
  - Who waits goes on waiting while the transaction works, however long. Where it has run no statement for as long as a
    lock is waited for (`CROMBOLO_LOCK_TIMEOUT_SECONDS`), it may be waiting for the one who waits: that one is
    answered busy. Time in which the process is at work counts an eighth, as a transaction that works in memory, on
    the published pages of a large site, runs no statement either. So with the 15 seconds set at first a wait that
    can't end is refused after 15 seconds on a quiet server and two minutes on one that never rests. What the thread
    was held for, as where the machine is short of memory, comes on top.
  - The time a request waits so isn't counted in the two minutes it may hold a content lock.
  - A beat, a lease renewed and a claim are asked in order too, so whoever looks for work left behind is behind every
    beat asked before it.
  - `readSnapshot` on a file reads on a connection of its own, with a queue of its own. In memory it is a transaction.
  - Postgres has none of this: each transaction has a connection of its own there.
- **The order they are taken in** (story `1069`). Whatever holds more than one takes them in this order, so no two
  can each hold what the other waits for:
  1. `Schema`, the types;
  2. `MediaTree`;
  3. `ContentTree`;
  4. `MemberTree`;
  5. in the transaction, the row of the current schema state: shared by a page's save
     (`assertNodeMayWrite`) and by what works on a copy of the version (`heldSchemaState`: an import, a revert,
     a members or users file, an extension's root page), and alone by a sync, before it writes any type.

  What writes in many transactions, such as an import of media or a script, can hold none of these throughout. It has
  no definitions of its own either, so its version moves on to the database's as each write begins (`followingState`,
  story `1074`). A server's own doesn't: it is where its files are, and its writes are refused while it is behind.

  A sync takes the trees only where it writes items again (`holdingWhatChanges` in
  `packages/schema/src/sync.ts`). An install that carries types takes them the same way first, as its own
  transaction holds `ContentTree`. `crombolo upgrade` takes the first four for all of its check and cut-over, so
  nothing is saved in between. Whoever holds the row may still ask for `MemberTree` if it holds `ContentTree`, as
  undoing a members file does: a sync that wants the members holds the pages first. On Postgres a lock taken
  under another is held until the outermost is let go, so reverting an import that brings types back takes the
  first four from its start (`sectionsAfter`). `KeyValues`, the migrations' lock, is taken last or alone: nothing holding it
  takes another.
- **A statement whose table was made again** (story `1073`). Postgres refuses a statement prepared before a restore
  made its tables and the `citext` type again, or an upgrade changed a table: *cached plan must not change result type*, or
  *cache lookup failed for type*. `PostgresDb` then prepares every statement of its pool afresh, and:
  - a statement outside a transaction is asked again. It was refused before it ran, so a write is made once;
  - a transaction is taken back, and run again from its start only where it and all it ran only read. A `SELECT … FOR
    UPDATE` or `FOR SHARE` counts as writing;
  - one that wrote, and a lock's own, are not run again: the caller gets the error, and nothing of the transaction is left.
    The next goes through.
- **Bounded holds and waits** (story `559`). One stalled request must not stall a
  node, so every wait and hold has a limit, and none is a setting:
  - *A lock taken inside a transaction uses that transaction's connection.* The
    first lock a chain takes opens a transaction for its advisory lock; locks it
    nests take theirs on the same one. A publish (Schema, MediaTree, ContentTree,
    then its own transaction) holds two pooled connections, where it held four
    of the five.
  - *Waiting for a pooled connection* is bounded as a content lock's wait is
    (`CROMBOLO_LOCK_TIMEOUT_SECONDS`, 15s): every statement and transaction
    outside a transaction reserves its connection with that bound, then answers
    the same 503 `Busy`, words and all. Before, a full pool queued every request
    until its client gave up, token routes included.
  - *Holding a content lock in a request* is bounded at 2 minutes
    (`DEFAULT_LOCK_HOLD_MS`). The server runs each request under `inRequest`, and
    the first lock it takes starts the clock. Past it the request answers 503,
    "This took too long, so nothing was changed", every transaction its chain
    began is rolled back, the chain may take no further lock or transaction, and
    the node logs a warning naming the route, the lock and how long it was held.
    Work outside a request (jobs, commands, boot) and migrations' `KeyValues`
    lock are not bounded.
  - *In every Postgres transaction crombolo opens* `idle_in_transaction_session_timeout`
    is 60s and `statement_timeout` 5 minutes (`POSTGRES_TRANSACTION_LIMITS`), set
    by one `set_config` statement at its start (with the lock's `lock_timeout`
    where a lock opens it), so a transaction left open or a statement stuck in
    it cannot hold a connection for ever. Set per transaction, not on the
    connection, they hold behind any pooler (PgBouncer, RDS Proxy); a single
    statement outside a transaction has no database-side limit. A migration step
    lifts both for its own transaction.
  - *A lock on Postgres is kept for as long as its work takes* (story `1290`). Its transaction is
    held to the same 60s, and says something every 15 while work runs under it. Its lock is asked for
    once more last before each commit (`assertLocksStand`). A server that stood still for over a
    minute, or whose connection to the database broke, has lost it, and another may have it: the
    transaction is rolled back, the work answers 503 "This took too long, so nothing was changed",
    takes no further lock or transaction, and the node logs a warning. What has committed is never
    told as failed because the lock's connection closed after. A machine that is gone loses its locks
    within the 60s, whatever the database's own keepalive is.
  - *Work that puts files in place, or takes them away, once its rows are in* asks the same just
    before each step: the journal's, those of an import and its revert, definitions sent from another
    site, and media. An import that lost its lock there takes it again and finishes, as it may run in
    a folder no server has. Where it can't, and for a revert, it says that its content is in, and
    leaves its folder and media: a server with that folder finishes it within a minute, or as it starts.
  - *What that doesn't cover:* a server that stands still for over a minute between asking and
    writing one file; files written back after a sync, one definition file saved directly, and a
    server bringing its own folder to Main's; and single rows written outside a transaction
    (synonyms, middleware switched off, a file carried into a workspace, an extension's role).
  - *Work outside a request that never ends* holds its lock for good. On the other servers a save or a
    publish waits `CROMBOLO_LOCK_TIMEOUT_SECONDS` (15s) and answers 503 "Someone else is changing this
    content right now. Try again in a moment." The server that holds it logs one warning after ten
    minutes, with the lock and the job that holds it. Restarting that server frees it.
  - *A published workspace's files* are written through its `MergeUndo`, which puts each back
    when the publish is undone or cut off, and refuses any write after.
  - *Outbound calls* a request waits on are bounded: a CI issuer's discovery and
    key set 10s, each schema store call 30s.
- **Background jobs** (`core/jobs`): interval scheduler for version cleanup,
  publishing scheduled changes, temporary-file cleanup, log scrubbing, keep-alive.
- **Problem details**: RFC 7807 responses and the `Umb-Notifications` header
  convention the backoffice reads for toast messages.

## Work that writes the database and files

The database's part of a piece of work is one transaction, whole or not there. Its files are neither, so a server stopped between
the two has to leave word of what is left. This lists each piece of work that writes both (story `1096`). What a workspace can hold is written by its publish alone (story `1119`). New work goes on the
journal below, as a publish is since `1098`; `1099` moves the older notes there.

**The journal** (story `1097`) is a table, `unfinished_work`, and what finishes its rows, `journal.ts`. To put a kind of work on it:

1. Declare a `WorkKind`: its name, the lock whoever does it holds, the steps a piece of it has, and its words for `crombolo health`. Add it to the list in `cut-short.ts`.
   Each step has to bear being done twice, and reads all it needs from the payload: the full text of its files, so that any server can do it in its own folder.
2. Note it. Where the database comes first, call `noteWork` in the work's own transaction; it throws outside one, and under a lock alone. Where the files have to come first, call `noteWorkFirst` before the
   first is touched and `madeWork` in the transaction; what isn't made is taken back (`takeBack`), once its server is gone or has said `leftWork`. Work that takes minutes outside a lock calls `atWork` as it goes.
3. Once it has committed, call `finishWork` with what this process can do. The row goes with the last step.
4. Register the same steps with the server's `journal` (`core.ts`). It finishes what is there as a server starts, once before the definitions are read and again when all is up, then each minute and before a publish or a revert.
   A step nobody registered waits for a server that has it.

What is done about a row, and about a file that isn't as either text has it, is in `journal-decisions.ts`. A mark left on another machine counts as work going on for two minutes (`AT_WORK_ELSEWHERE_MS`).
Work that needs one server's folder says `needsPlace`: it is left to that server, which health names.

The first kind, `main-files` (`main-files.ts`), is the files of a change of Main and what follows them: files, folders, settings kept in caches, the mark that the site waits for a restart, the schema store, templates, open workspaces told, and media files nothing names.
`savedWhole` runs a change against a copy of the site's definitions (`definition-copy.ts`), notes what it changed there, and touches the site's own files only once the rows are in. A disk that can't be written, or a store that doesn't answer, still refuses the
change beforehand. One that fails after it leaves the change saved and its note waiting.

What a sync has to read first is read from that copy too (`savedSynced`), in the transaction that keeps the note, so a sync that refuses leaves the site's files untouched and nothing is put back. `savedFiles` is for files no sync reads: it needs no copy.
A sync of the site's own files writes what waits before it reads any (`definitions-waiting.ts`), and takes nothing from them while some still does: they are older than the database.
Another process can change them while they are read, as `Schema` holds nothing between processes on SQLite (`docs/data-model.md`, "Dialect strategy"). So a sync, `savedWhole` and an upgrade each ask in their transaction whether anything waits
or the files differ from what was read. A sync and a save begin again, five times at most; then a save is refused, and a sync applies nothing. The development watcher says nothing of that, as whatever changes the files calls it again.
Nothing in this release writes its files first, so `noteWorkFirst`, `madeWork` and `takeBack` wait for `1099`.

The second, `site-packages` (`site-packages.ts`), is the packages a publish or a revert changed, by folder. It takes minutes and reaches the network, so `finishWork` never does it: `installPackages` does, under no lock of the database, after the publish has let its locks go,
at a start and each minute. A lock file in the folder, `.crombolo/installing.json`, keeps two processes from installing at once (`folder-install.ts`). `.crombolo/packages-wait.json` says the same for `crombolo start`, which installs before a server reads the code and has no database open.

**With a note that outlasts the server.** Each step of these bears being done twice.

| Work | Its note, and what that holds | Steps after the database | Finished by, and when | Under | A server without its files | `crombolo health` |
| --- | --- | --- | --- | --- | --- | --- |
| A publish and the revert of a change (`workspace-schema.ts`, `prepared-files.ts`) | A row of `unfinished_work`, in the publish's transaction: each file's text before and after, and the name it is prepared under beside its place | Files renamed into place, emptied folders, settings, the mark of a restart, the schema store, the `components` instruction, open workspaces told of a conflict, a deleted language's media files | `journal`: at a start, each minute, before the next publish or revert, and by the command line's type commands. Prepared files no note names: `endPrepared`, at a start and before the files are compared with the site's list | `Schema` | Puts them in its own folder | “Work cut short” |
| The packages a publish or a revert of a change alters (`site-packages.ts`) | A row of `unfinished_work`, in the publish's transaction: the folders. And `.crombolo/packages-wait.json`, before the files are put in place | `bun install` from the lockfile in each folder; the mark of a restart, where none is there; the row and the file removed | `installPackages`: after the publish, at a start and each minute; `crombolo start`, before a server reads the code | `.crombolo/installing.json` in the folder; no lock of the database | It is one folder's: publishes of the site's code need one that is shared | “Work cut short”, and not to restart yet |
| A new workspace filled by a staging or a revert (`filling-workspaces.ts`, story `1257`) | A row of `unfinished_work`, in the transaction that opens it: the workspace. It is said to be at work every 30 seconds | None: what fills it is several transactions, the last of which takes the row away | `journal`, which takes the workspace away: at a start and each minute | `MediaTree` | Takes it away | “Work cut short” |
| Media files of a published change (`staged-media.ts`) | `Crombolo.MediaToPutLive:<workspace>` in `key_value`, in the publish's transaction: each file, and whether it is live or lost | Each held file copied to where it is served from; the held copies removed | `finishPuttingLive`: at a start and each minute | `MediaTree`, for each file | Finishes it, where the media store is shared | A file that is lost, under “Media storage” |
| Files of deleted media (`files-to-delete.ts`) | `Crombolo.MediaFilesToDelete:` and `Crombolo.MediaFilesToDeleteNow:`, in the deletion's transaction: the paths | Each file nothing names any more kept for some days, or removed | `finishDeletingFiles`: at a start, each hour, after the next deletion or publish | `MediaTree`, for 200 at a time | Finishes it, where the media store is shared | Nothing |
| Redirects after a rename, a move or a publish (`redirects.ts`) | `Crombolo.RedirectsToRecord:`, in the change's transaction: the addresses before it | Each redirect stored, and the instruction | `finishRedirects`: **at a start only** | No lock | Needs none | Nothing |
| Redirects after the address settings change (`url-options.ts`) | `Crombolo.AddressesToRedirect`, in the change's transaction: the settings before it | As above, for every address | `redirectAfterUrlChange`: **at a start only** | No lock | Needs none | Nothing |
| An upload not yet saved (`placed-media.ts`) | A JSON file beside the upload in the media store, before anything is saved: who is at it | The file removed, if nothing names it | `removeUnsavedMedia`: at a start and each hour, once its owner is gone | `MediaTree`, `ContentTree` | Finishes it, where the media store is shared | Nothing |
| An import or a replace (`import-finish.ts`) | `Crombolo.ImportToFinish:<run>`, in the content's transaction: the folder. The plan is in it (`importing.json`), with the site data sealed | Folders and definitions swapped, the list of the site's files, then code and its packages installed, site data, hostnames | `finishImports`: at a start and each minute, once its owner is gone. One whose content never went in is taken back | `Schema` for the files and types; none for the code, which can take minutes | Says so in its log, and leaves it | “Work cut short”, with the folder |
| The revert of an import (`revert-progress.ts`) | `Crombolo.RevertToFinish:<run>`, in the content's transaction: the folder. How far it got is in it (`reverting.json`) | Files, types, dictionary and the list of files, then code and media files | `finishReverts`: at a start, each minute, or by the same command again | As an import | As an import | “Work cut short”, with the folder |
| A restore (`backup.ts`) | `backups/.restoring.json`, on disk before anything is put back | Database, files, media | A person, who restores again. The site doesn't start until then | None: no server runs | It is one folder's | “Work cut short” |
| An extension installed, upgraded or removed by its host (`host-installs.ts`) | A row of `extension_job`: its state, and what is done of it | Its grant, settings, content, pages and tables | Any server, once the lease of the one at it has run out | The job's lease | Brings its own copy up to date | Nothing |
| A definition Main still takes (`savedWhole`: a member type, a type moved, a folder of types), a workflow saved, deleted, or turned off and on, a site file's definitions given to a folder, a language added, changed or deleted, the address settings, a type's search engine fields | A row of `unfinished_work`, in the change's transaction: each file's text before and after | Files, the schema store, a deleted language's media files | `journal`: at a start, each minute, before the next such change, publish or revert | `Schema` | Puts them in its own folder | “Work cut short” |
| A member type's own code saved, the import in *Settings → Schema*, an extension's types swept (`savedSynced`, `synced-save.ts`) | The same, in the sync's transaction | Files, the schema store | The same | `Schema`, then what holds the items | The same | The same |
| A template, component, form, action, route, middleware, stylesheet or script saved, renamed, deleted or moved (`savedFiles`, `main-files.ts`) | The same, in the transaction that records the change as its author's | Files | The same | `Schema` | The same | The same |
| A publish 0.117.0 or before was stopped in (`publish-journal.ts`) | `.crombolo/publishing/<id>.json`, on disk; nothing writes one any more | Each file put as it was after, or before where the publish wasn't made; the schema store; the `components` instruction | `recoverPublishes`: with the journal | `Schema` | Doesn't know of it: the note is in the folder it is about | Nothing |

**No note at all.**

| Work | Order, and lock | Stopped halfway | Goes in |
| --- | --- | --- | --- |
| An extension installed or removed on the site's own disk (`bundle-admin.ts`, `marketplace.ts`) | Files, grant, settings, content and pages, one after another; no lock around them | Some of it is there, until a person does it again | `1099` |

**Needs no note.**

- *A workspace's definitions and files* are rows, written in the transaction that saves them.
- *Hostnames* (`domains.ts`): `crombolo domains` writes the file and applies it. The file is what holds, and each start applies it whole.
- *A server taking up types another published* (`schema-follow.ts`) writes files alone, and begins again at its next look.
- *Keys a sync gives* are written into the files after it (`writeKeysBack`). The database has them already and finds them by alias.
- *The bytes of a public file* (`public-bytes.ts`, story `1221`) go to the media store first, and are named by a row after. Those without one go a day later, by the time in their key.
- *The upgrade's announcement* (`upgrade-holding.ts`) is the database alone, and *the kept files of deleted media* (`kept-files.ts`) are a list with an end date.

**What the tables ask of a journal.** Three shapes, not one:

1. **The database, then files.** The note goes in the work's own transaction and holds the texts, or names bytes kept elsewhere. It is always finished, never taken back. Definitions, languages, address settings, search engine fields, what follows a publish, and, once turned round, a publish.
2. **Files, then the database,** where the files can't be read from a copy. The note has to be committed before the first file, by itself, and marked as made in the database's transaction. Unmarked, it is taken back.
3. **Work outside any lock,** for minutes, such as installing packages. A free lock says nothing of it, so it needs a work mark, and a way back where it can't be finished.

## Toolchain

| Tool                   | Version  | Why                                                                                                                                                                             |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Bun**                | ≥ 1.3    | runtime, test runner, bundler and package manager — the whole build; built and tested against 1.4.4                                                                             |
| **TypeScript**         | ^7.0     | typecheck only (`tsc --noEmit`)                                                                                                                                                 |
| **Biome**              | ^2.5     | format and lint, one tool, one config                                                                                                                                           |
| **openapi-typescript** | **^6.7** | generates `contracts/generated/` from the vendored contract — see below                                                                                                         |
| **LogTape**            | ^2.3     | the server's logging: message templates with properties, as Serilog's, written as Serilog's compact JSON for the log viewer — zero dependencies of its own                      |
| **Deno**               | 2.9.6    | runs each installed extension's server half in a process of its own, confined by Deno's permissions (story 311, [`extensions.md`](extensions.md)); arrives with `bun install` |
| **Docker Compose**     | v2       | supplies Postgres for the test suite, runs the stack and the test suites in containers — `oven/bun:1-slim`, `postgres:18-alpine` and Playwright's image for the browser suite |

Docker is optional: it supplies Postgres for the test suite and can run the stack,
but `bun test` against SQLite needs nothing but Bun, and the Deno that `bun install`
brings. Nothing in the build, test or
run path needs Node, npm scripts, or .NET/NuGet.

### Why openapi-typescript is held at v6

TypeScript 7 is the native port, and its package no longer exposes the JavaScript
compiler API:

```js
// typescript@7.0.2 package.json
"exports": { ".": "./lib/version.cjs", "./unstable/ast": …, … }
```

The main entry now provides `version` and `versionMajorMinor` and nothing else, so
any tool reaching for `ts.factory` fails. `openapi-typescript@7` builds its output
as a TypeScript AST and dies with `Cannot read properties of undefined (reading
'createKeywordTypeNode')`.

**v6 emits strings and has no `typescript` dependency at all**, so TypeScript's
version is irrelevant to it. The output shape is compatible with everything
`packages/contracts/src/types.ts` consumes — `responses[200].content['application/json']`
is identical between the two majors — and generation takes ~50 ms.

The trade-off is that v6 is superseded. Its output omits the `parameters` and
`requestBody` placeholder members v7 emits for operations that have none, which is
harmless for `ResponseOf`/`RequestOf`/`ParamsOf` today but is the thing to check
first if a future need seems to hit a gap. The alternative, when it matters, is a
small emitter of our own rather than reintroducing a second TypeScript.
