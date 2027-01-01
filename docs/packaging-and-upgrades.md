# Packaging and upgrades

Two questions that decide whether this is a framework or a monolith: how a site
consumes it, and what happens on a major version. They are designed together,
because the second is unsolvable without the first.

## Part 1 — The split between this repo and a site

### What a site looks like

```
my-site/
├── package.json          `@crombolo/crombolo` as a peer (`^0.99`), extensions as dependencies — see bundles.md
├── crombolo.config.ts    site name, database, paths, providers
├── server.ts             import config from './crombolo.config.ts'; export default await crombolo(config)
├── schema/               data, media and member types, languages, schema.ts — see schema-as-code.md
├── components/           templates (.tsx), and page types as content-types/<alias>.type.ts
└── crombolo.sqlite       content, users, versions — never schema
```

The site owns **files**; its **database** holds editorial data. The framework
ships the migrations and runs them.

### What had to change in this repo — done in story `010`

An audit found four things that would have broken the moment a site imported
these packages. All four are fixed:

1. **The composition root is in the wrong place.** `apps/site/src/{server,ports,
   database,config,adapters/*}` — the wiring of repositories to API ports, the
   database bootstrap, the backoffice mount — lives in what should be the *site*.
   A consumer would have to copy ~600 lines and re-copy them on every upgrade.
   It moves to a framework package, `@crombolo/server`, and `apps/site` becomes a
   true reference site: config, `components/`, `schema/`, a three-line `server.ts`.
2. **Inter-package dependencies are undeclared.** Packages import
   `@crombolo/core` 19 times, `@crombolo/contracts` 5, `@crombolo/data` 1 — all
   resolved by tsconfig `paths`, not `package.json`. Only `data` declares a
   dependency. The workspace has been masking this. Every package declares its
   dependencies as `workspace:*`; the umbrella `@crombolo/crombolo` package depends on all.
3. **`vendorDir` is a relative path** from `import.meta.dir`. Under `node_modules`
   it points at nothing. It resolves `@crombolo/backoffice-dist` instead.
4. **No `exports` fields** (except `render`). Packages work on Bun only because it
   runs `.ts` directly; there is no public/private boundary and so nothing to
   promise semver stability on. Each package gets an `exports` map; anything not
   listed is private.

### Packages

| Package | Contents | Who depends on it |
| --- | --- | --- |
| `@crombolo/crombolo` | umbrella: re-exports `@crombolo/server`, the CLI, the config type | **sites** |
| `@crombolo/server` | the composition root, `crombolo(config)`, ports and adapters | `@crombolo/crombolo` |
| `@crombolo/backoffice-dist` | **the built backoffice only** — static assets, about 45 MB, versioned in lockstep | `@crombolo/backoffice-host` |
| `@crombolo/core`, `data`, `auth`, `api-management`, `backoffice-host`, `render`, `contracts`, `schema`, `transfer` | as today, plus the schema package and `transfer` (the content bundle format — `content-transfer.md`) | `@crombolo/server` |
| `@crombolo/content` | every page and media write and the rules it follows (`architecture.md`, "Content writes"); `@crombolo/content/rules` is the part without the database | `@crombolo/server`, `api-management`, the CLI |
| `@crombolo/delivery-client` | a typed client for the Delivery API, built to JavaScript (`delivery-api.md`, "Typed apps") | **apps**, never a site |
| `@crombolo/common` | the contracts outside code is written against (`Result`, the middleware contract), built to JavaScript, no dependencies | `@crombolo/core`, sites, apps and packages |
| `@crombolo/next-integration` | a Next.js App Router front end, built to JavaScript, Next.js and React as peers (`delivery-api.md`, "A Next.js front end") | **Next.js apps**, in a site's `web/` |

The CLI, the extension SDK and the opt-in packages (`entra`, `simple-redirects`,
`remote-conformance`, `shopify`, `commerce-sample`, `deepl`, `translation-sample`) are in [`api.md`](api.md), "These
packages are supported in their own right".

**Why the built backoffice is its own package.** It changes only when the pinned
Umbraco version changes; the code packages change every release. Shipping it
inside `@crombolo/crombolo` would put 45 MB in every patch. Building it on the user's
machine would need the ~30 bundling peer dependencies in their project and a
lifecycle script, which Bun disables for untrusted packages — so "it works after
`bun install`" could not be promised. A separate package is published from
`packages/backoffice-dist/dist`, built from the fork by `vendor:backoffice`, exactly as Umbraco ships
`Umbraco.Cms.StaticAssets`. Serving read-only files from `node_modules` at runtime
is fine.

### The two-axis version rule

A crombolo major is a two-axis upgrade: our framework **and** the pinned Umbraco
backoffice, whose Management API contract changes between Umbraco majors.

**One Umbraco backoffice major per crombolo major, never mixed.** `crombolo@1`
pins `@umbraco-cms/backoffice@18`. The contract (`contracts/OpenApi.json`) is part
of the framework, not the site; a site never generates or vendors anything.

### The CLI

`bunx crombolo <command>`, shipped in the umbrella package:

| Command | Does |
| --- | --- |
| `init` | scaffold a site: config, `schema/`, `components/`, `server.ts` |
| `start` | run the site; prints a new administrator password unless given `--keep-admin` or `CROMBOLO_ADMIN_PASSWORD` |
| `upgrade check` / `upgrade check --fix` | the pre-upgrade report; with `--fix`, apply its additive part to the live site — Part 2 |
| `upgrade` / `upgrade --plan` | run the upgrade, gated on a clean check; `--plan` prints the DDL and conversions without executing |
| `types sync` / `types check [--static]` / `types export` | apply `schema/`, validate it (and report what a sync would do), or write the database out as files |
| `generate` | emit TypeScript types from `schema/` |
| `admin reset-password` | what `start:local` does for the administrator |

## Part 2 — Promoting metadata, and upgrades

The daily case is not a framework upgrade. It is a developer adding a property
in development and promoting it to test and then production. The process is
designed for that first; a framework release is the same process with one more
source of change.

### One process, three sources of change

What is reconciled is always *what the deployed files say* against *what this
database has*. The difference can come from:

1. the site's `schema/` diff — daily;
2. the site's own value migrations (`schema/migrations/`) — when a change needs
   data moved, not just declared;
3. a framework release's migrations and converters — occasionally.

`crombolo upgrade check` examines all three together; `upgrade` applies all
three. A framework upgrade is simply a release in which the third source is not
empty. Same commands, same ledger, same dashboard.

**Content is not promoted *by a deploy*.** Metadata flows development → test →
production; content lives where it is edited. Moving content — a campaign
promoted up, or production content pulled down to develop against — is a
separate, explicit act with its own artifact and its own audit trail:
`crombolo site export --subtree/check/import`, in `content-transfer.md`. Nothing
about a deploy touches content.

### Why Umbraco majors hurt

Not DDL. In order:

1. **Schema and value migrations are conflated.** When a property editor changes
   its stored JSON shape, Umbraco rewrites every `umbracoPropertyData` row
   eagerly, at upgrade, in-process. Hours on a large site; a half-migrated
   database if it fails; no way to see what will happen first.
2. **Opaque state.** One GUID in `umbracoKeyValue`. No record of what ran when,
   no view of the SQL before it runs.
3. **No way back.** Migrations are destructive within a release, so the previous
   version cannot run against the upgraded database. Downgrade is unsupported.

### Schema migrations

The state-chain model is kept (it handles concurrent development branches better
than sequence numbers) and hardened:

- **A ledger.** `migration_history(name, from_state, to_state, applied_at,
  duration_ms, checksum)` alongside the state key. Every upgrade is auditable and
  precisely resumable.
- **`crombolo upgrade --plan`.** Runs each pending `up()` against a recording
  `Db` that captures statements instead of executing them, and prints the exact
  DDL. A migration that reads data to decide what to write is reported as
  unplannable rather than guessed at.
- **Expand/contract, enforced.** A migration declares itself `expand` or
  `contract`. An expand adds tables, columns, indexes, and never removes or
  renames. A contract may only remove what an expand introduced in an *earlier
  release*. From 1.0 it may itself only ship in a **major** (`x.0.0`), so every
  minor and patch is additive and can be rolled under live nodes. Before 1.0,
  breaking changes are allowed and any release may carry one. A contract names each expand it removes from
  (`contracts`), and may say why it cannot run on a database that still uses what it drops (`refuses`, story `765`):
  every pending step is asked before the first runs. The plan is linted at build time, so the rule cannot be broken by
  accident: that a step does only what its kind says is tried on a release commit
  ([Tried beside the release before](#tried-beside-the-release-before)). Consequence: the previous version always boots against the upgraded
  database, which is what makes rolling back a release possible.
- **Boot refuses a database newer than the code, unless it is newer by expands
  alone.** `expandsAhead` follows the ledger from the code's final state to the
  database's: where every step on the way is an expand, the release before runs
  on it as it is, with a warning naming them, and neither migrates nor seeds it.
  A contract among them, or a state the ledger does not link back, is refused
  with a message naming both states. `crombolo upgrade` on the older release
  still refuses it. The check of the site's own types at boot judges the database the
  same way from 0.101.0 on: before, a site with types of its own was refused there, so
  a server older than 0.101.0 does not start on a database a newer release upgraded,
  though its renderer does (story 601). The back office's database health check says so as a
  Warning naming the steps, and `crombolo status` as a note (`framework.ahead`
  in its JSON), not a problem: a rollback is a state the site is meant to run
  in (story 468). The site's own tables and a bundle's are not covered: one
  ahead of the code is still refused, naming its owner.
- **Schema operations on the dialect seam.** `addColumn`, `addIndex`,
  `renameTable`, `dropColumn` — with SQLite's copy-table dance for the ones it
  cannot `ALTER` — so migration authors stop writing raw DDL twice.
- **A bundle's own chain.** A wired bundle that owns tables has a chain of its
  own, under its own state key and ledgered with its id in the `bundle` column,
  held to the same expand/contract rules against its own version and run after
  core's in every upgrade ([`bundles.md`](bundles.md), Part 4).

### What a release may change, and what it declares

The rule a cluster depends on, stated once. Within a major, every migration is
an **expand**:

| Within a major — allowed | Deferred to the next major — a contract |
| --- | --- |
| a new table, column or index | dropping a table, column or index |
| a new nullable column, or one with a default | renaming a table or column (an expand adds the new one; the contract drops the old) |
| widening a type (`varchar(50)` → `varchar(255)`, `integer` → `bigint`) | narrowing a type, or adding `NOT NULL` to a column old code leaves empty |
| a backfill that only adds data | a purge of retired data (`types purge`) |

So the previous release always keeps working against a database the next one
has migrated, and a cluster can be rolled one node at a time. A contract may
only remove what an earlier release's expand added. From 1.0 it may itself only
ship in `x.0.0`; before 1.0, when breaking changes are allowed, any release may
carry one (`mayShipContract`). `MigrationPlan`'s lint enforces both when the
plan is built, so a post-1.0 minor carrying a contract fails every test before
it can be released. A release with a contract is still declared breaking, and
a cluster upgrading across it should not be rolled one node at a time.

**The release declaration.** Every release states the result in the published
`@crombolo/crombolo` package.json:

```json
"crombolo": { "migrations": "compatible" }
```

`compatible` means every migration the release ships is an expand; `breaking`
means it ships a contract, which only a major can. The value is **derived**
from the plan by `migrationCompatibility(plan, release)`, never typed:
`release:version` writes it, `tests/migrations.test.ts` fails if it drifts from
the plan, and `release:publish` refuses a manifest that disagrees. It lives in
the manifest so it can be read from the registry for any version
(`npm view crombolo@<version> crombolo`) without installing anything. The
enterprise distribution's upgrade runner reads it, and refuses to roll a
release that declares `breaking` or declares nothing.

### Value migrations: check, fix, then upgrade

When a release changes what the data must look like — a property editor's stored
format, a new required property, a new constraint — existing content has to be
brought into line. Rather than converting on the fly and running two versions
side by side (considered and rejected as too heavy), the design is a
**pre-upgrade phase** that proves and prepares the data while the current
version is still live, so that the upgrade itself has nothing left to fail on.

**The guarantee:** the upgrade never runs against data it has not already
verified and prepared. It cannot half-fail on content.

Two commands:

```
crombolo upgrade check          read-only report of everything the upgrade would do to the data
crombolo upgrade check --fix    applies the additive part now, on the live site
crombolo upgrade                re-checks, backs up, contracts, cuts over, records the run
```

**An upgrade refused at its last step** (story `1068`). The files can still be refused as they are taken in, by
something the check doesn't look at. The upgrade then ends as any refusal does, with the reason and a refusal's exit code. It isn't in
`upgrade ledger`, and the site keeps the types it had. The framework's own steps that had run stay, and are listed. Run it
again once the cause is gone. Nothing can be saved between the check and the last step: the upgrade holds both.

#### Three kinds of finding

The check classifies what it finds, because they resolve differently:

| Kind | Example | Resolved by |
| --- | --- | --- |
| **Auto-fixable** | a new required property that declares a `default`; a renamed alias; a backfill for a new column; a value-format conversion | the tool, mechanically |
| **Needs a person** | a required property with **no** default, missing on existing pages; a malformed value; a removed editor with more than one replacement | someone choosing or writing the value |
| **Blocking** | a type removed while content of it exists; a reference that resolves to nothing | the schema author changing the schema |

A `default` in the schema file is what moves a finding from the second row to
the first (`schema-as-code.md`). Each finding names the document, property
and culture, the reason, and links to the document in the backoffice.

A required property is looked for by its `key`, so one renamed keeps its values and needs
nothing. One that varies by language needs a value in each language a page has, and in no
other of the site's. A page in no language yet counts in the site's default one. A `default`
fills each language that lacks a value and leaves the rest (story `976`).

#### Fix early, because fixing is expand

Some findings cannot be *reported*; they must be *made right*, and "made right"
can be structural. A required property that needs human values cannot be filled
in until the property **exists** — and in the live version, it does not yet. So
the pre-upgrade phase creates it.

That is safe because creating it is pure **expand**: a property type row, a
column, a table — all additive, all tolerated by the running version (its queries
name their columns, and the schema sync never deletes what files do not mention).
And it is useful: **the new field appears in the live backoffice**, so editors
fill it in with the site they already have, before any upgrade has happened.

It is safe for the *site* as well, because every element created early carries
the version it goes live in (`since`, `schema-as-code.md`), and the running
site treats anything newer than its own version as pending: editable in the
backoffice, **not enforced by validation**, not rendered, not in the Delivery
API. A new mandatory property therefore never blocks a publish on the live site,
and a template on the old version cannot accidentally render a half-filled
field. When the new checkout deploys, its `schema.ts` version makes the
elements live; there is no switch to flip.

So the upgrade splits along the expand/contract line *in time*:

1. **`upgrade check --fix`** applies everything additive: creates missing types,
   properties and columns — each stamped with the target version as `since` —
   applies declared defaults; backfills; renames. It takes the automatic backup
   first, and it is loud about being a write.
   `--set <type>.<property>=<value>` applies a chosen value everywhere it is
   missing, so a decision made once covers four hundred pages.
2. **People resolve what needs a person**, in the live backoffice, where the new
   fields now show. `check` is re-run until it is clean.
3. **`upgrade`** re-runs the check itself and refuses while anything still needs
   a person or is blocking (`--force` proceeds and records who, when and why).
   Then: backup, value conversions eager and in place, any contract the release
   carries, the ledger.

#### What the check covers

| Check | Example |
| --- | --- |
| Value conversions that would fail | malformed legacy JSON; a value of an unexpected type |
| Required data that is missing | a new mandatory property on existing pages |
| New constraints the data would violate | a unique index over existing duplicates; NOT NULL over nulls; orphaned references |
| Removed or renamed property editors still in use | with the editor to migrate to |
| Site schema changes (the definition files) | the same categories, over the site's own diff |

The last row is the point: `crombolo types check` for a site's own schema diff
and `crombolo upgrade check` for a framework release are **one mechanism** —
"what would this change do to the data, and what does it need?"

### In production

The check is data-dependent, so its results in one environment say nothing about
another. Every environment gets its own check, its own fixes and its own
upgrade. Staging rehearses the *mechanism*; only the production check tells you
what production *needs*. A deploy promotes nothing between environments except
files; content moves only when somebody transfers it
(`content-transfer.md`).

#### Three classes of change

`upgrade check` classifies the pending change, and the class decides the
deployment. A mandatory property without a default does not break *reads* — it
makes unfilled pages fail validation on their next edit, which is what Umbraco
does today — so it is a different class from a value-format change, which does.

| Class | Contains | Deploy | Data work |
| --- | --- | --- | --- |
| **Additive** | new types and properties, optional columns, configuration; **removing a property**, which retires it and keeps its data | rolling, zero downtime; the boot sync expands (a retirement waits for the cut-over when the change also needed a fix) | none |
| **Data-requiring** | mandatory without a default; a rename; a split or computed value | rolling, zero downtime | yes — before the deploy if pages are to stay valid, but deployable with pending items |
| **Breaking** | a value-format conversion | rolling, **readers unaffected**; old nodes go read-only for the conversion | yes, and it must be clean first |
| **Contract** | a **purge** of retired data; a column drop | a later release, once no node reads the old shape | — |

A per-environment policy decides whether data-requiring items **gate** a deploy:
`strict` for production; `pending-allowed` for development and test, where a
developer promotes and fills things in afterwards.

#### Site-authored value migrations

This is what stops the same fix-up being repeated in every environment, with
the content growing each time:

```
schema/migrations/0007-split-summary-into-intro-and-standfirst.ts
```

```ts
export default defineValueMigration({
  since: '2.4',
  from: { type: 'article', property: 'summary' },
  to: [{ property: 'intro' }, { property: 'standfirst' }],
  convert: (summary) => splitAtFirstParagraph(summary),
})
```

Written once in development, committed with the schema change it belongs to,
and run by `check --fix` in **every** environment against that environment's
content. What the framework converts for a field given another editor is
[built in](schema-as-code.md#a-field-given-another-editor).
The ledger records which have run where. What is left for people is only what
is genuinely editorial — a value someone has to decide — and defaults and
`--set` shrink even that.

#### Versioning without friction, and without committing from a pipeline

Daily changes cannot mean daily hand-edited version bumps — and a stamp written
into the repository by CI would have to be committed back, so that is ruled out
too. The version had been doing two jobs; they are separated:

| Job | Source | Lives in |
| --- | --- | --- |
| **Ordering** — an older node never writes over a newer database | a monotonic **revision** supplied at deploy time: the CI build number, or `git rev-list --count` | `CROMBOLO_SCHEMA_REVISION`, or a gitignored `schema/.revision` written into the *artifact* — never the repository |
| **Intent** — "this goes live from release X" | the human `version` in `schema.ts` | the repository; changed rarely, only to say something |

A deployment's identity is the pair `(version, revision)`, compared
lexicographically. Development runs at revision 0 and applies on hash
difference. The "same version, different content" rule becomes a sanity check:
an identical pair with a different hash means a modified tree was deployed under
the same revision — refuse.

`since` gets simpler. **The database row carries the exact `(version, revision)`
that created each element**; the file carries `since` only when a person wants
to delay something. That is what makes early creation correct: `check --fix`
runs from the new artifact at revision 4573 and stamps that on the rows; live
nodes at 4501 see them as pending; the deployment at 4573 makes them live. No
file is written and nothing is committed.

#### The promotion pipeline

```
PR              crombolo types check --static    parse; references resolve; classify expand/contract;
                                                  a migration accompanies any rename or split
publish -> dev    boot sync applies; the developer fixes the three pages, or writes a migration
deploy -> test  check --fix runs the migrations against test content; the dashboard lists
                the rest; policy pending-allowed, so the deploy proceeds
deploy -> prod  check against production, read-only
                --fix runs the same migrations against production content
                editors resolve the remainder in the live backoffice
                check clean -> rolling deploy; or, for a breaking change, the window below
```

The static check runs on the pull request, before any environment is involved,
and it is the one that says: this rename has no migration — write one, or it is
data-requiring work in every environment it is promoted to.

#### A breaking change in production, step by step

No maintenance page. Values are append-only and tagged with the schema state
that wrote them (`data-model.md`), and **only a node at the current state may
write** — so an old node keeps serving reads at its own state, cannot corrupt
anything, and is drained by the load balancer.

| | Step | Who, from where | Live site |
| --- | --- | --- | --- |
| 1 | `upgrade check` | pipeline or operator, running the **new release's** CLI, read-only | unaffected |
| 2 | `upgrade check --fix` | operator; backup first | elements created early under a *prepared* state; old nodes fully writable; new fields pending in the backoffice |
| 3 | editors resolve every *needs a person* item | editors, in the **live** backoffice | unaffected |
| 4 | `upgrade check` until clean | pipeline | unaffected |
| 5 | `upgrade` | operator or pipeline; backup first | re-checks and refuses if anything is outstanding, then the state becomes *current*: **old nodes go read-only** and keep serving reads as-of their own state; the converted versions `--fix` appended become the ones new nodes read |
| 6 | start new nodes | pipeline | they read as-of the new state: converted values; editing resumes here |
| 7 | stop old nodes | pipeline | — |

Readers never see a maintenance page. Editors on old nodes are paused for the
length of the conversion — seconds to minutes — and new nodes accept edits as
soon as they are up. The CLI runs from the new release against the database,
never on a live node; `upgrade` holds the content-tree lock and re-runs the
check inside it.

**Write gating, precisely.** Every write transaction reads the latest `current`
`schema_state` row — `FOR SHARE` on Postgres — and aborts with 409 if the
database is ahead of the node. `upgrade` takes the same row `FOR UPDATE` to
advance it, so a write either commits before the cut-over or is refused after
it. On its next cache-instruction poll an old node notices, switches to
read-only with a banner in the backoffice, and reports unhealthy so traffic
drains. A node *ahead* of the database refuses to boot until `upgrade` has run:
nodes must equal the current state — behind means read-only, ahead means wait.

**Contract is still a later release.** A purge or a column drop breaks old
*reads*, and old nodes read until they are stopped. The lint allows a contract
only against an expand from an earlier `current` state.

#### A breaking change on several servers

The table above is a site's own schema change. A framework release's contract is
one the servers still on the last release cannot follow at all: 0.103's migration
131 changed how data type settings are stored, and a 0.102 server that reloaded its
pages showed single pictures and links in their stored form. Serving what it had
cached was not enough either: a request also reads redirects, members-only access,
protected media, search, forms and dictionary words from the database.

So, since story 636, `crombolo upgrade` announces a contract before it runs it
(`Crombolo.Upgrade.Holding` in `key_value`, naming the release it brings), and a
server on an earlier release that reads the announcement on its poll collects its
holding page while the database is still as it knows it, says so under a key of its
own, and from then on answers every request from that copy and fails `/health`
(`packages/server/src/holding-page.ts`, `upgrade-holding.ts`). `upgrade` waits for
each to say so or stop being seen, never refuses over them, and names them. After
the contract the announcement stays, so an older server holds until it is replaced,
whatever fails after it; an upgrade that ran no contract withdraws it. Once it is finished, every server on the new release is
told to reload, and `Crombolo.SiteUpgraded` is raised for a CDN. A server from
before 636 does not know to step aside; it is named as not answering. The operator's
steps are in `operations.md`, "Upgrading a site on several servers".

**An upgrade that stops** (story 966). The announcement says which upgrade made it (`id`), the newest
ledger row then (`ledger`), and a count the upgrade moves on every ten seconds (`beat`). It is
`broken` once an upgrade ended with a contract in, and `done` once one finished.

- *With a contract ledgered since `ledger`* it stands, whatever became of the upgrade. Running
  `crombolo upgrade` again finishes it, and takes nothing back where no contract is left to run.
- *With none*, a server that has seen the count stand still for three minutes by its own clock drops it for every
  server, and what stood before it (`before`) stands again. Any server on 0.117.0 or later does so,
  holding or not.
- *On SQLite, behind a transaction of minutes* in a server (a large revert), the upgrade can write neither its count nor
  its steps. It fails as busy with nothing changed, and is run again once that has ended. The count that stood still
  can have its announcement dropped too, which starts no upgrade: only `crombolo upgrade` does.
- *Who is running* is judged by whether a server's row in `server` moves on while the upgrade watches, and an
  answer is taken for this upgrade by the `id` it names, so no two clocks are compared. One not seen for
  a minute by the upgrade's clock is watched for two polls first, and not named if it says nothing.

What a server from before 0.117.0 does, beside an upgrade by this release or a later one:

| | 0.103 to 0.116 |
|---|---|
| The upgrade fails or is stopped with Ctrl-C before a contract | Serves again at its next poll: the upgrade withdraws the announcement |
| The upgrade is killed before a contract | Holds until `crombolo upgrade` is run again, or until a server on 0.117.0 or later has run for three minutes |
| The upgrade fails after a contract | Holds until it is replaced. An upgrade by a release before 0.117.0 let it serve again |
| Its holding page takes long | Isn't seen meanwhile, so the upgrade gives it the whole wait (105 seconds) before it says that it stopped |
| It starts while an upgrade is announced | Runs jobs until its first poll, some seconds later |
| Its answer | Names no upgrade: it is taken where it says that server's release, answers from before having been cleared |

#### The upgrade dashboard ships in the first release

Step 3 is where the process lives, and editors do not read terminals. `check`
writes its findings to a `change_report` table with a **stable shape**; the
backoffice has an Upgrades and imports dashboard reading it — counts by kind, each item with
a link to its page, items marked resolved as re-runs stop reporting them.

It must ship now rather than with the first real upgrade: during any future
upgrade the live backoffice is the *old* version, and it can only show findings
if it already knows how. A dashboard shipped first, against a stable table,
lets whatever version is live surface whatever the next version needs.

#### What stays true throughout

- Content editing never stops during steps 1–4; editors are doing the fixing,
  in the tool they use, on the live site. Schema editing is already off in
  production.
- `--fix` and `upgrade` back the site up first, into `backups/` (story 637); on
  Postgres with `pg_dump` here or in Docker, else refused without `--backup-taken`
  or a configured `CROMBOLO_PG_DUMP`.
- Every step is recorded in the ledger with who, when and from which node.

### Two rules that follow

**Production never auto-upgrades.** Today boot migrates immediately, which would
defeat the check the moment a new version is installed and started. Development
auto-upgrades, running the check first and stopping on anything that needs a
person. Production requires an explicit `upgrade`; a boot with an upgrade pending
refuses with a message naming the versions and the command.

**Rollback is a backup.** In-place conversion is not reversible, so both `check
--fix` and `upgrade` take a backup before writing: the same backup as `crombolo backup`, in the site's
`backups/` and named "before upgrade to <version>", which `crombolo restore` puts back
([operations](operations.md#backing-up-and-restoring)); on Postgres without the tools to
take one, a refusal unless `--backup-taken` is given or `CROMBOLO_PG_DUMP` is configured. Expand/contract on *schema* still
means the previous version's code runs against the upgraded database, so a
release that carried no value conversion rolls back cleanly — most releases.

### What this costs

- People must resolve their findings before an upgrade can proceed: a human
  step on the critical path, done in the tool they already use, and the step
  that makes the upgrade safe.
- A field can appear in the live backoffice before the deploy that introduces
  it. Deliberate — it is how it gets filled in — and gated by `since`, so it is
  badged as pending and has no effect on validation or the rendered site until
  its version deploys.
- Editors on old nodes are paused while `upgrade` converts — seconds to
  minutes, with no failure branch left in it. Readers are never interrupted.

### Site schema upgrades follow the same rules

A site's `schema/` files are code, so a change to them is a deploy and gets the
same discipline: removing a property leaves its values in place (expand), and a
later cleanup removes them (contract). `crombolo types check` is the same pre-upgrade
check run over a site's own diff, with the same `--fix`, and refuses a change
that would orphan content. And when a framework release changes the file form, as
0.93 did, `crombolo upgrade definitions` converts every file — a reviewable commit
(story 507) — and when it moves where they are kept, as 0.94 did, the same command moves
them, the site's open workspaces with them (story 521). A site's open workspaces are
converted with it too, from the format before 0.93 as from the layout before 0.94, each rebuilt as it opened and as it is and converted as the site is,
and one left behind by an earlier run is converted by running the command again; until
then the server will not open or publish it (story 529). A 0.92 database holds the hash
0.92 took of its definitions, which took in the template lines and a form's `[[workflow]]`
that 0.93 dropped and renamed. So the conversion records that hash and the converted
one as `upgradedFrom` in `schema.ts`, and a production upgrade takes the definitions as
unchanged rather than refusing them for want of a new version (story 539,
[`schema-as-code.md`](schema-as-code.md)). The areas and verbs story 663 renamed need no
record: a group is hashed by its names from before as well, whichever its file gives, and a
database holding that hash is taken as holding the definitions
([`permissions.md`](permissions.md), "Names from before 0.105").

## Part 3 — Decisions taken when stories `012`–`015` were planned against story `011`'s code

These refine Part 2 rather than change it; stories `012`–`015` are the slices.

- **Conversions run at `check --fix`, and only there.** Values are
  append-only and tagged with the state that wrote them, and a `--fix` writes
  under a *prepared* state that no live node reads as-of. So converting early
  costs nothing and removes the editor pause Part 2 budgeted for step 5.
  `upgrade` converts nothing: it re-runs the check, and a value an old node
  wrote after the fix that still needs converting is an outstanding finding,
  so it refuses until `check --fix` is run again. The guarantee tightens: the
  upgrade writes no content at all.
- **Pending is one comparison.** `since_state_id` (the deployment that created
  the row) and `since_version` (the file's explicit delay) both live on the
  element row; `isPending(row, nodeState)` is the only place the rule exists.
- **No client change for the pending badge.** Names and descriptions are
  decorated in the API response (`Title (goes live in 2.1)`). The shipped client
  code is a framework package on the same footing as an installed npm extension —
  the upgrade dashboard and the Overview, the read-only banner, the TSX editor entry
  point and the element-type hint. All of it is *registered* through
  `umbraco-package.json`, never patched into Umbraco's own elements, so an
  upstream bump cannot silently drop it; the one exception is the TSX entry point,
  which does patch, and says why in its own header.
- **Findings are per document and culture** with the backoffice link, upserted
  by `(code, subject, property, culture)` so a re-run resolves what it stops
  reporting rather than duplicating it.
- **Policy is an environment setting**: `CROMBOLO_UPGRADE_POLICY=strict|
  pending-allowed`, defaulting from `NODE_ENV`. `--force` overrides one run and
  is ledgered with the reason.
- **Health.** `/health` (non-contract) returns 200 at the current state and 503
  in compatibility mode or with an upgrade pending, so a load balancer drains
  an old node without the backoffice being involved.
- **Fresh databases install anywhere.** The production refusal to auto-migrate
  applies to an existing database with pending steps; the initial state is an
  install and proceeds, so a new environment needs no extra command.
- **Contract lint is by release.** A `contract` migration names the `expand`
  it removes, and the plan refuses unless the expand shipped in an earlier
  framework release — the same rule as "a later release", made checkable.

### As built

- **A prepared sync is additive only.** It creates types and properties and
  updates what is harmless, but an existing property keeps its editor, its
  optionality, whether it varies by language and the type it is on, and nothing is retired — those wait for the cut-over. A field of the new files that needs the name of a renamed one waits too, listed as `(new)`. Old nodes
  therefore stay exactly as writable as before `check --fix` ran; the report
  lists what was deferred.
- **Converted values are written into the target editor's storage column**
  under the prepared state, filed against the event of the row they convert,
  so a published version keeps reading as one version on either side of the
  cut-over.
- **A field given another editor is converted by what is there, not by the ledger** (story `975`): what the
  field was and will be, and which of its values have no twin yet. So one changed back and forth is converted each time,
  and the ledger's row for it says only that it was done. The rules are in
  [schema as code](schema-as-code.md#a-field-given-another-editor).
- **Reads are as-of the node's state, drafts included.** An old node's editor
  shows old-format values, its renderer renders them, and re-saving an
  unchanged value appends nothing. What it *changes* becomes an
  `unconverted-value` finding, and `upgrade` refuses until `check --fix` has
  converted it again.
- **The report is a table with an endpoint.** `check`, `check --fix`,
  `upgrade` and a development boot write `change_report` under
  `source = 'upgrade'`;
  `GET <backoffice>/crombolo/api/change-report` (session required) returns
  it with the node's health; the dashboard and the banner are a framework
  package served at `<backoffice>/crombolo/`, registered like an
  installed npm extension.
- **`/health`** answers 503 once the poll sees the database ahead of the node,
  and the document API answers 409 to its writes.
- **Backups** (story 637): before `check --fix`, `upgrade` and `types purge`, a backup
  into `backups/`, counting toward the ten kept: SQLite with `VACUUM INTO`, so what is
  still in the write-ahead log is in it; Postgres with `pg_dump`, from the `PATH` or in
  Docker. `CROMBOLO_PG_DUMP` takes it instead when set; with neither, `--backup-taken`.
- **`types purge --older-than <days>`** is the only thing that deletes
  values; it is ledgered as a contract step.
- **The framework's steps run before the site check** in `check --fix` and
  `upgrade` — they are expand-only and ledgered, so applying them ahead of a
  refusal costs nothing — while the read-only `check` on a database behind
  the framework lists those steps and defers the site part until they have
  run. The CLI therefore never needs the server's boot path, which in
  production refuses exactly this situation.

## What an environment is

```bash
bunx crombolo status          # and --json for a deploy step to assert on
```

```
  site       Harbourstone Distillery   /app
  database   postgres db:5432/crombolo   reachable
  schema     files 1.1.0  database 1.1.0+4573   up to date
  framework  no migration pending
  content    11 document(s), 5 media, 9 element(s); last import 2026-10-01T06:24:14Z
  findings   0 blocking, 0 need a person, 25 automatic, 0 resolved
  versions   crombolo 0.99.2, backoffice 18.2.0, bun 1.4.4
```

It exits non-zero when something would stop the site working — the database
unreachable, framework migrations pending, compatibility mode, or findings that
need a person — so a pipeline can use it as a gate. It opens the database rather
than bootstrapping it, and on SQLite will not even create the file: asking a
node what it is must never be the thing that changes it.

## Upgrades

Framework releases and a site's own schema changes go through one process
(`docs/packaging-and-upgrades.md`): a read-only **check** that classifies
the change and lists what the data needs, a **fix** that applies the additive
part and every conversion early — under a state no live node reads — and an
**upgrade** that refuses over anything outstanding, runs the framework's
migrations, and cuts over. Findings land in the backoffice's **Upgrades and
imports** dashboard (Settings), each linked to its page and grouped by where it came from
— a pending upgrade or an arriving content bundle; a server that has fallen
behind shows a read-only banner, answers 409 to writes and 503 on `/health`.

```bash
bunx crombolo upgrade check                 # read-only: classification and findings, into the dashboard
bunx crombolo upgrade check --fix           # backup; apply the additive part and conversions early
bunx crombolo upgrade check --set article.summary="tbc"   # one value everywhere it is missing
bunx crombolo upgrade                       # re-check, backup, framework steps, cut over, ledger
bunx crombolo upgrade --plan                # the DDL pending framework migrations would run
bunx crombolo upgrade ledger                # migration_history
bunx crombolo types purge --older-than 90  # delete long-retired properties, types and data types, with their values
```

Templates are type-checked tag by tag in releases after 0.7.0: each tag's
attributes are checked, and a JSX expression is typed as markup rather than text
(`rendering.md`, "Types").
Nothing renders differently, but `crombolo components check` and the view editor
may report a misspelt attribute, a value of the wrong type, an event handler, or
a component annotated as returning `string`. Fix the views, or set
`"jsxImportSource": "@crombolo/crombolo/loose"` in the site's `tsconfig.json` to check them
as before while they are fixed.

Migration 020 renames API users' client IDs from `umbraco-back-office-<name>` to
`crombolo-back-office-<name>`. Secrets are untouched, so an integration keeps
its secret and needs only its client ID updated — but it will get
`invalid_client` until it is. The backoffice's own `client_id` is unrelated and
unchanged; see `docs/backoffice-hosting.md`.

### Server actions in their old place

Sites made since story `219` kept server actions in `actions/` beside `components/`, listed them
as `actions` in `crombolo.config.ts`, and imported them as `#actions/…` through a subpath import
in `package.json`. From story `644` they live in `components/actions/`, and from 1.0 (story `646`)
a site still keeping any of the three does not start: `createServer` throws `ActionsBeforeError`
(`actions-before.ts` in `@crombolo/server`), and `crombolo start`'s page says to run
`crombolo upgrade check --fix`. There is no second loader, so 1.x has one place for actions.

`crombolo upgrade check` names each file in `actions/`, each file that imports one (by the
modules it reaches), the config's list and the `package.json` mapping, and changes nothing.
`--fix`, after its backup, which carries `actions/`, the config and `package.json`:

- moves each file to the same path under `components/actions/`, so `actions/shop/cart.ts`
  becomes `components/actions/shop/cart.ts` and its actions `shop/cart.add`;
- rewrites every `#actions/…` import, and every relative one into `actions/`, to a relative
  import of the moved module, and a moved module's own relative imports to follow it;
- takes `actions` out of the config, with the comment just above it and the imports that only
  fed it, and `#actions/*` out of `package.json`'s `imports`, dropping `imports` when it is left
  empty.

It is all or nothing (`upgrade-actions.ts` in the CLI). Nothing is written, the clash is named and
the command exits 21 when a file would land on one already in `components/actions/`, when a moved
module would import something outside `components/` (a view is rendered from a snapshot of the
tree, and nothing above it, `rendering.md`), or when the config's `actions` is not a plain
`actions: { … }` to take out. A site with none of the three is left untouched.

### Forms as they were before

Until 0.109.0 a form was a file of its own, `components/forms/**/<alias>.form.ts`, drawn by a component
beside it where it had one, and running the code of `handlers/`. Nothing but the conversion reads one now
(story `752`). A form is a component over a type and an
action now ([`forms.md`](forms.md#a-form-as-a-component-story-741)). From story `751` a site that still has
a `.form.ts` or a file in `handlers/` does not start: `createServer` throws `FormsBeforeError`
(`forms-before.ts` in `@crombolo/server`), naming each file, and `crombolo start`'s page says to run
`crombolo upgrade check --fix`.

```sh
crombolo upgrade check          # each form, the files it becomes, or why it is left; changes nothing
crombolo upgrade check --fix    # backs up, then writes them
```

**A site with old forms goes through 0.109.0:** it installs 0.109.0, converts there, and upgrades again after. From
0.110.0 what the old forms left in the database is dropped, and a site that still uses any of it is refused the upgrade
([below](#what-01100-refuses)).

Walked through:

1. **Before installing 0.109.0,** let the forms' handlers finish, and publish or discard any workspace that
   changed a form, its component or a handler. The check names each that is left, and `--fix` changes nothing,
   the database included, until none is: a handler still waiting is dropped with 0.109.0's `crombolo jobs drop <id>`. An entry waiting
   for approval is kept, and is approved as before.
2. **Install it, and run the check where the code is kept.** A site whose code arrives by a deploy is converted
   in its repository, on a copy that has its content: the address of a page a form goes on to, and whether
   there are Library forms, are read from the database.
3. **Read what it says,** then run it with `--fix`. Each form becomes:

   | File | What it is |
   | --- | --- |
   | `components/content-types/<alias>.type.ts` | its type: what it asks, its limits, its conditions, a page's or a group's on each of its fields |
   | `components/forms/<alias>.tsx` | the form, of its key and alias, its markup written out, or its own component's |
   | `components/actions/forms/<alias>.ts` | its action, where it had handlers, a validator, a page to go to, or kept no entries; `onApproved` where it did something on approval |

   What forms share is written once: `components/shared/form-field.tsx`, which draws a field around an input of
   the form's own; the modules of `handlers/`, their code unchanged, in `components/lib/handlers/`, or in
   `jobs/handlers/` where one reaches code outside `components/`; `jobs/forms.ts`, which runs them, added to
   the config's `jobs`; a data type for numbers with decimals; and the type the Library forms become. A page's
   `<Form>` loses `submission`, and one that drew a definition draws the form, `<ContactUs />`. The version in
   `schema/schema.ts` goes up a minor step, as a site in production takes one version of its definitions.
4. **Write what it left.** The check says of each what stands in its way and what to write. Run it again
   until none is left: nothing is converted twice.
5. **Change the class names it lists.** A field's class is by its input, `crombolo-form__field--text` where it was
   `--shortAnswer`, and a page of a form in steps is a `crombolo-form__step`. They stop nothing, and are listed
   until the site's stylesheets and components no longer name them.
6. **Deploy, run `crombolo upgrade`, and clear a CDN.** A page open since before, or kept by a CDN, is answered
   410: "This page has changed since you opened it. Load it again to send your form.", with a link to it.

**A form is converted whole or left,** with every file of it as it was, and the code it runs where it was, a copy
going with the forms that share it. The rest are converted. One is left where

- its own component uses `pages`, `form`, or `<FormPage>` and `<FormGroup>` other than as it was first
  written, takes a prop of a page's, or reads what a field's type does not say;
- a page gives its `<Form>` a `layout`, `layoutProps` or `components`, or reads its definition;
- a handler has a secret header, whose value is sealed in the database. The header is named, never its value:
  an action reads one from the environment;
- it has an extension's field that no extension here offers now, or that two do, or one given settings the
  field offered does not take, or whose extension cannot be asked;
- it has an extension's handler;
- what it did cannot be said exactly: two conditions no one condition holds, a sender written with a name,
  `PUT`, a choice from a source written into an e-mail by its name, an upload of a form that keeps no entries,
  a page to go to that is not published, a validator that reaches code outside `components/`.

**An extension's field** becomes the field of the same name that an extension offers now,
`extensionField<string>('acme-forms/postcode', { country: 'AU' })`, with the settings it had. The check starts each
extension apart, as `crombolo types check` does, to ask what it offers, and only where some form names a type that is
not built in. So install, before converting, a release of the extension made for 0.109.0, and grant it: one that
is not granted, is turned off or does not start is named, with what to do about it. The form is drawn with the class
`crombolo-form__field--extension`, where it was `--postcode`, and the check lists where that is named. A box of an
extension's is always answered now, so its check is asked about one left unticked.

**An extension's handler is always left.** It ran with settings the extension declared. What an extension offers in its
place is a function, which takes whatever its author chose, so a call written for you could fail in the background with
nobody told. Where an extension here offers a function of the handler's name, the check gives the call to write, with
the entry and the settings the handler had; look at what the function takes first. A setting that may hold a secret, by
its name or by what it looks like, is written as `process.env.…`, and its value is never shown.

**Library forms** become elements of one type in the site's code, `formBlock`, whose picker names the form and whose
component hands it their words. 0.109.0 does it, for the Library forms in the database: its `--fix` writes the code, and
the elements themselves are changed as the site next starts, or by its `crombolo upgrade`, each with the words it had
in every version. A page's form picker that named one still does, and draws it. From 0.110.0 only a Library form in a
content file is converted, and one in the database is refused.

**Entries stay where they are,** as a form keeps its key.

**What handlers were run with is deleted.** Each run held a copy of the entry's answers, sensitive ones included, in
`form_handler_run`. Migration 160 deletes those that have finished, and 162 the table.
`form_entry.library_key` stays: entries from before are filtered by it.

#### What 0.110.0 refuses

Migration 162 (`DropOldForms`, story `765`) drops `form_handler_run`, `form_handler_secret` and
`content_type.form_key`, which 0.109.0 kept for a server of 0.108.0 beside it, and retires the types forms had for
their Library forms. A database that still has a Library form of before, in the recycle bin or a workspace too, or a
handler's run waiting or running, is refused, and is left as it was:

- `crombolo upgrade` says each, before its backup and before it announces anything to other servers. `--force` does
  not pass it.
- `crombolo upgrade check` says the same, and its `--fix` changes nothing.
- A start in development, which migrates, stops before the first step. One in production says an upgrade is waiting, as
  for any.

The way on for a Library form is 0.109.0: install it, run `crombolo upgrade check --fix` and `crombolo upgrade`, then
upgrade again. A handler still waiting is finished by the release that queued it, or dropped with 0.109.0's
`crombolo jobs drop`. A site of 0.108.0 with none of these goes to 0.110.0 in one step.

A bundle, a site's export, an extension or a change made on a release before that holds a `.form.ts` or a
handler is refused by name (`formsBeforeIn`): upgrade the site it came from first. A change that takes one away
is taken.

Where it is: `packages/cli/src/support/upgrade-forms/`, `plan.ts` first; `oldFormsHeld` in
`@crombolo/data`.

### Forms with a name Crombolo uses itself

From 0.110.0 no form is called `add`, `all`, `delete`, `entry`, `forms`, `retry` or `state`, whatever the case (story
`780`, [`forms.md`](forms.md#names-a-form-cannot-have-story-780)). A site with one does not start: `createServer`
throws `FormNamesError` (`form-names.ts` in `@crombolo/server`), and `crombolo upgrade` says the same.
`crombolo upgrade check` names each, and `--fix`, run where the site's code is kept, renames it:

- `components/forms/state.tsx` becomes `stateForm.tsx`, or the next free name, and what imports it follows.
- Its old name is written in it as its `key`, where it has none. Its entries and the pages that show it are found by that,
  so nothing in the database changes.
- What it exports is renamed as well, unless something takes it by other means than its name, as `import()` does.

One that cannot be read, or whose name another form has too, is left with what to write, and an open workspace that
changes one stops it: publish that on the release before, or undo the change. A bundle, a site's export or a change that
holds one is refused by name (`formNameRefusedIn`): upgrade the site it came from first.

### Routes in the config

From story `211` a site listed its route handlers as `routes` in `crombolo.config.ts`. From 0.110.0 they are the
modules of `components/routes/` ([`rendering.md`](rendering.md#route-handlers), story `767`), and a site whose
config still lists any does not start (story `768`): `createServer` throws `RoutesBeforeError`
(`routes-before.ts` in `@crombolo/server`), naming each path, `crombolo install` and `crombolo upgrade` say the
same, and `crombolo start`'s page says to run `crombolo upgrade check --fix`. An empty list stops nothing.

```sh
crombolo upgrade check          # each route, the file it becomes, or why it is left; changes nothing
crombolo upgrade check --fix    # backs up, then writes them
```

Run it where the site's code is kept, and commit what it writes. What it does:

- **Each route goes to a module of `components/routes/`**, as a named export. A file that held only routes moves
  whole. One written in the config takes its comment, and the imports it uses, to a file named after its path. A
  `fromRouteModule` is written in a module of its own.
- **The site's own code that only routes use goes to `components/shared/`**, with what it imports in turn:
  `src/records.ts` becomes `components/shared/records.ts`. Every import of a moved file is rewritten, and each
  file is listed. A route such a file declares is passed on by a module in `components/routes/`.
- **`routes` is taken out of the config**, with the imports and constants only it used.

The new files are checked as a save is, then every file is written or none. A route that cannot be moved exactly
is left in the config, the others move, and the command exits 21 until none is left:

| Left because | What to do |
| --- | --- |
| it reads something the config declares | write that in a file under `components/shared/`, and import it in both |
| it needs a file that something else uses too, a job say | move the file to `components/shared/` by hand, and change both imports |
| the list is built in a way that cannot be read: a condition, a `map` | list each route by name, or write its module by hand |
| a file is already where it or its code would go | rename one of them |
| the order of the list gives an address to the less exact of two routes, or neither is more exact | change one path, or answer both from one route |
| a file reads its own place (`import.meta.dir`), or a save of the module would be refused | what it says |

What moved is now read with the components: a save changes it with no restart, and it is run again with each
change, so a timer or a connection its top level starts is started again.

`upgrade check` also names what `components/routes/` holds that is no route, as that stops the start as well.
It names anything in `components/middleware/` that is no middleware (story `770`) for the same reason: move it elsewhere
under `components/`. `--fix` moves neither.
A bundle, a site's export or a change whose config lists routes is refused by name (`routesBeforeIn`): upgrade the
site it came from first.

Where it is: `packages/cli/src/support/upgrade-routes/`, `plan.ts` first. The config is read as text
(`code-tokens.ts` in `@crombolo/core`), and each route in it matched to the one the config gives when it is run.

### Names renamed while two releases run

A name that is stored, and that the release before looks for, is written beside the new one
rather than over it, so both releases find theirs while they run on one database (story `794`,
migration 165). `Crombolo.Workspace.Merge` keeps its row beside `Crombolo.Workspace.Publish`, in
a group, on a page of its own and in a CI rule, and a webhook keeps an old event beside the new:

- **Read, an old name is the new one,** once. Nothing shows or checks the old one.
- **Saved again, a group or a CI rule holds only the new,** so a right taken away here is gone.
  Until it stops, the release before reads such a group without the old name; it checks nothing
  by it (story `650`). A webhook saved again keeps both, as the release before raises events by
  the old one.
- **An event the release before queued** is sent under the new name by whichever node sends it
  here.
- **The old ones go** in a `contract` migration, when the old permissions do (story `619`).

Migration 173 (story `855`) does the same for `data` and `Crombolo.Data.Sensitive`, now `tables` and
`Crombolo.Tables.Personal`. A site's definitions keep their version: a group is also hashed by those names alone
(`hashBeforeTables`), as 0.111 to 0.113 took it.

Story `854` took areas away with no step at all: `types`, `approvals`, and `form-entries:manage` held without
`form-entries:sensitive` stay stored for the release before, and are dropped as they are read (`droppedArea`,
`withoutLoneReview`). `docs/permissions.md`, "Names from before 0.105".

What one site asks of another over the remote protocol is in `docs/remote-protocol.md`, "Names
from before 0.111".

## Templates

A template is a `.tsx` file in the site's `components/`, executed by Bun with
`jsxImportSource: "@crombolo/crombolo"` (the `init` scaffold sets it), or
`"@crombolo/crombolo/loose"`, the same runtime with attributes left unchecked. There is no virtual
DOM: the JSX runtime renders straight to an HTML string. A page names its layout in the file rather than the database — the same
choice Umbraco makes, which parses `Layout = "…"` back out of the Razor source:

```tsx
export const layout = 'siteLayout'
export default function ChildPage({ model, nav }) { … }
```

A layout receives the rendered page as `children`. Templates get `model` (an
Umbraco-shaped published-content object with `value()`/`text()`/`html()` and
ambient culture, `fallback: 'language'` following each language's fallback),
`nav` (parent/children/ancestors/root in the page's culture, kept out of the
model as Umbraco does), `culture` and `dictionary(key)` (a dictionary item in
the page's culture, then its fallback languages).

A partial is any component under `components/` that a template imports and
renders (`<Breadcrumb model={model} nav={nav} />`). The Settings section edits
them, and stylesheets (`css/`) and scripts (`scripts/`), as files; a new partial
view starts from a TSX skeleton, and "from snippet" offers TSX versions of
Umbraco's snippets.

The editor reads TSX rather than Razor, and type-checks it against the site's
own types: `@crombolo/crombolo`'s and the site's type files, served
to monaco by `<backoffice>/crombolo/api/editor-types`. So `model.` completes,
and a mistake is underlined in the editor rather than found on the next
`typecheck` — see `docs/backoffice-hosting.md`.

## A site whose code a host runs

A self-hosted site deploys its repository: `bun install`, then
`crombolo start`, or `server.ts`, which passes its `crombolo.config.ts` to
`crombolo()`. An older scaffolded `server.ts` calls `crombolo()` without its
config, and anything that runs it boots without the site's bundles; the release
notes give the fix.

A site on a host that runs the server for it deploys one bundle instead
([`bundles.md`](bundles.md), "A site package with code"):

1. `crombolo site build --out <dir>` packs the content, the schema, the views
   and the code the site's `crombolo.code` names.
2. The host runs `crombolo site check-code <dir>` against the CMS version it will
   run, and refuses the deploy if it lists any problem. The check runs none of
   the site's code.
3. The host runs `crombolo extension install <dir> --code-into <site dir>` into a fresh
   directory, where its own `@crombolo/*` packages resolve, and
   `site apply` for the content.
4. The host starts the new directory and retires the old one. A server half is
   wired only at boot, so new code always means a restart, and the boot is
   where the wiring in `crombolo.config.ts` is checked.

The `@crombolo/*` packages are peers of the site, so the host's copy of the
CMS is the only one. An upgrade of the CMS needs no change to the site's code,
as long as its peer ranges admit the new version, and `site check-code` says
whether they do.

## Publishing

Storage follows Umbraco exactly: `content_version.current` marks the draft,
`document_version.published` marks the published version, and publishing is
_freeze the draft as published, then fork a new draft_. Saving a draft creates no
new version; only publishing does. Rollback copies an old version's values into
the current draft and never rewrites history. A publish beneath an unpublished
ancestor is refused rather than creating an unreachable route. A page that
varies by culture publishes culture by culture: each culture points at the
publish it went live with, so publishing Danish never publishes English's newer
draft, and every mandatory language must be published.

---

## Releasing to npm

The workspace publishes as **one fixed-version set**: every package under
`packages/`, one version, released together. `@crombolo/crombolo` is the only package a site installs; the
`@crombolo/*` packages are its dependencies, pinned to the exact same version.
`@crombolo/cli` is the one worth installing alone — on a machine that runs
commands against a site rather than serving it.
Independent semver was rejected because none of these packages is independently
useful — `@crombolo/data` means nothing without `core`'s entity shapes — so a
version matrix would buy flexibility nobody wants.

`@crombolo/backoffice-dist` shares the version too, although it is 45 MB of
built client. It used to track the `@umbraco-cms/backoffice` release it vendors
(`18.2.0`) and move only when bumped by hand. A version npm already holds is
skipped, so every later patch to the vendored client (Settings moved to the
header, the rebranding) went unpublished, and sites installed from npm ran the
first build. In step with the rest, each release ships the client as it is
built. `dist/VERSION` names the Umbraco release it was built from, and that is
what the status page reports as the back office's version.

Packages ship **TypeScript source**, not compiled JS: `exports` points straight at
`src/index.ts`. Bun runs it, types come free, and there is no build step, no dual
ESM/CJS and no sourcemaps. The cost is that crombolo is Bun-only — `engines.bun`
says so — and a consumer's `tsc` typechecks our source rather than declarations.

`@crombolo/delivery-client` is the one exception, because it is installed by an
app, not a site, and an app's toolchain cannot be assumed to run TypeScript from
`node_modules` (Node will not strip types there; Next.js needs
`transpilePackages`). In the workspace it is source like the rest; publishing
builds `dist/index.js` and `dist/index.d.ts` and packs it under a manifest whose
`exports` point there (`scripts/delivery-client.ts`), then puts the source
manifest back. It has no dependencies, and no site depends on it.

`@crombolo/next-integration` and `@crombolo/common` are built the same way, for the same reason. `tsc`
emits them file for file (`scripts/built-package.ts`), so the `'use client'` and
`'use cache'` directives Next.js reads stay at the top of their modules, and
relative imports are rewritten to `.js`. `next-integration` depends on `common` and
the delivery client; Next.js and React are peers. In the workspace a site's `web/` reads its
source through `transpilePackages`.

The runtime dependencies include `@logtape/logtape` and `jose`, and no cloud
SDK: the AWS SDK left with the assistant (story 179), and a test keeps it out.
The
thirty browser packages in the root manifest (tiptap, monaco, lit, the Umbraco
client) are build-time only: `vendor:backoffice` bundles them into
`backoffice-dist`, so a site never installs them.

### Cutting a release

```sh
bun run release:version 0.3.0   # manifests, bun.lock and the VERSION constant
bun run check && bun run docker:test:sqlite   # Postgres runs in CI
bun run release:dry-run         # pack and verify, publish nothing
git commit -am "release 0.3.0 --release" && git push origin main
# once that CI run has passed, tried beside the releases before it, with the browser suite,
# the load tests:
git tag v0.3.0 && git push origin v0.3.0
```

The tag is what publishes. `release.yml` runs no tests: its `verified` job checks the
tagged commit passed `ci.yml` on `main` as a release commit, tried beside the releases
before it, with the browser suite and the load tests (`--release` in its message; `bun run release:verify-ci`), then it checks
the tag matches `packages/crombolo/package.json` and runs `release:publish`,
which packs with Bun — that is what substitutes `workspace:*` for a real version —
and uploads each tarball with npm, which signs provenance from the workflow's
OIDC identity. It needs an `NPM_TOKEN` secret with publish rights to the
`@crombolo` scope.

`@crombolo/backoffice-dist` goes first. It is by far the largest package, and npm can
serve it minutes after taking it, so nothing else is published until npm lists it and
answers for its tarball. After 15 minutes the job fails with nothing else published;
run it again once npm serves the package.

A version the registry already holds is skipped rather than failing the run, so a
release that failed part-way can be tagged again under a new version.

Two traps the tooling closes, both of which publish a broken package silently:

- **`bun.lock` records each workspace package's version**, and `bun install` will
  not refresh it — not even with `--force`. Since `bun pm pack` resolves
  `workspace:*` from the lockfile, a manifest bump without a lockfile bump
  publishes packages pinned to a version nobody released.
  `release:version` updates both, `tests/packaging.test.ts` asserts they agree,
  and `release:publish` re-reads every packed manifest before uploading it.
- **Two artefacts are generated and git-ignored** — `packages/contracts/generated/`
  and `packages/backoffice-dist/dist/`. `release:publish` refuses to start unless
  both are present.

### Tried beside the release before

A release that declares `compatible` promises that nodes of the release before keep
publishing and serving while it upgrades their database. On a release commit, two `beside`
jobs try it on Postgres (story 601), and a tag without them is refused whatever its
message says:

- **Beside which:** the newest release on npm below the candidate, and the newest patch
  of the minor before the candidate's. Where they are the same one, the second job says so
  and passes.
- **What is tried:** the older release, installed from npm, runs as a server and a
  renderer. The candidate, installed from its packed packages on a copy of the site, upgrades
  the database under them. Its copy is then brought up to it with `crombolo upgrade check --fix`,
  as the new nodes of a rolling deploy carry the site's files as that release wants them (from
  0.104.0, server actions in `components/actions/`); the old release's site is left as it was.
  `crombolo status` of the candidate then names the two older nodes as still running, and no
  command (story `1111`).
  The old server then publishes a new page and a change to an earlier one, the
  candidate's server publishes another beside it, and the old renderer serves all three.
  A release before 0.118.0 also puts pages, media and Library items in the recycle bins while it runs beside the candidate,
  edits one there, puts what is in another in order and deletes the place of a third, and the candidate lists them, restores
  them and empties the bins (story `1155`, `scripts/left-in-bin.ts`).
  Both old nodes are then restarted on the upgraded database. Only the renderer is for
  releases before 0.101.0, whose server refuses one.
- **What is not:** it publishes pages. A column only forms or comments use could be dropped
  and not be missed.
- **Skipped** where the candidate, or a release between the two, declares `breaking` or
  declares nothing. Nothing else skips it.

`release:version` writes what it will be tried beside under the version's heading in the
release notes, so give the notes that heading first. The jobs fail when the line is missing
or names other releases, and the GitHub release repeats it with a link to the run.

Locally, after `bun run generate:types` and with the back office built:

```sh
bun run docker:release:beside --against newest
bun run docker:release:beside --version 0.99.3   # beside a release named
```

### A lived-in site upgraded

Story `954`. The `beside` jobs upgrade a new site. On a release commit, four `lived in` jobs upgrade one that has been worked in: from
each of the last two releases, on SQLite and on Postgres.

1. **The earlier release is lived in.** It is installed from npm, and `scripts/lived-in-site.ts` works in a new site with that release's own command line: changes by
   hand, imports and publishes; things in each recycle bin; types changed since their pages were written; people limited to a branch and a language; and
   workspaces open, waiting for approval, approved, scheduled, and due while the upgrade runs. It notes what the site held before each change. A release before 0.118.0 leaves drafts in Main too, of two people and of one who then left (story `1121`), pages with a time to publish, a time to unpublish and both (story `1122`), and in each recycle bin one edited there, one whose contents were put in order there and one whose place is gone (story `1155`).
2. **The candidate is installed over it** from its packed packages, in the same folder and on the same database, and `crombolo upgrade` is run.
3. **What it must keep:** `crombolo content check` finds nothing, the site holds what it held, what waits still waits, what was due is live, people keep their limits, and each draft that was in Main is in a workspace of whoever saved it, and each time a page had is one scheduled change. On a copy, what was changed in the recycle bins is listed as it was, restored and deleted; what the site holds is compared without it.
4. **What was open is finished:** each workspace is published, or says why not. On a copy of the upgraded site each earlier change is reverted, newest first, or
   names what it can't bring back. The damage check is run after each.
5. **Files from before the upgrade are used after it:** the site's users file, its content files and its whole-site file, each written by the
   earlier release, are applied to another copy, which then holds what it held. Its content files must be taken, uploads and all: a refusal of what the
   site itself wrote is a fault (story `1108`). One question is let through, of the earlier release's files alone: 0.116 and before wrote no key for a media
   folder (story `983`), so a folder made on the site is asked about.

What each release's notes say under *Upgrading* is tried by hand when the story is built, as most of it is true of one release. What an answer or a
refusal says is in the job's log.

Every fault is listed at the end, and any fails the job. A release that should keep something else needs a line in `lived-in-site.ts`, written with what
the last two releases' commands offer. Nothing here is a `crombolo` command: it changes nothing a site does.

Locally, after `bun run generate:types` and with the back office built:

```sh
bun run docker:release:lived-in --from newest
bun run docker:release:lived-in --from one-before --sqlite
bun run docker:release:lived-in --version 0.115.0    # from a release named
```

### Continuous integration

`ci.yml` runs on every push to `main` and on pull requests, and a release publishes
only a commit it passed on `main`:

| Job       | Does                                                                                                                   |
| --------- | ---------------------------------------------------------------------------------------------------------------------- |
| `check`   | Biome + `tsc --noEmit`, after generating the contract types |
| `clispec` | the CLI's spec, scored against its checker |
| `client`  | builds the client (cached), runs `check:modules`; the test jobs restore it, since about twenty tests skip without it |
| `test`    | the suite in shards: SQLite and Postgres side by side on `main` (story 085), SQLite alone on a pull request |
| `integration`, `integration-postgres` | the CLI end to end: creating a site, content transfer, the server roles and the upgrade; on Postgres, the files where the database matters |
| `image`   | builds the container image |
| `extensions` | an extension built and checked on Windows; on macOS in a workflow of its own, `macos.yml`, which no release waits for, since GitHub often has no macOS machine free |
| `windows` | line endings, the compose file, the hooks and the checks, natively on Windows |
| `next`, `spa` | the Next.js front ends (15 and 16) and the single-page app, built against the CMS |
| `browser` | the Playwright suite — opt-in on `main`, always on a release commit (see below) |
| `load`    | the load tests and benchmarks — on a release commit only |
| `sequences` | 20 minutes of operations one after another, chosen by a seed, on each database (story 938) — on a release commit only |
| `beside`  | the release tried beside the ones before it — on a release commit only (see below) |
| `lived-in` | a site worked in on each of the last two releases, upgraded to this one on each database (story 954) — on a release commit only (above) |

The browser suite is the one job that does not run every time. It takes ~7 minutes
at one worker and is the most sensitive to a busy runner, so on `main` it runs only
when the commit message contains **`--browser-tests`** or **`--release`**. A release
commit says `--release`, which runs the load tests and the sequences as well, and a tag is published only
on a commit whose run passed with all three. Pull requests never run it.

It installs Chromium onto the runner rather than running inside Playwright's image,
because every other piece of that job is one the jobs above already prove works.
Chromium rather than Chrome means a CI failure reproduces anywhere with
`bun run docker:test:browser`, Apple silicon included, where Chrome has no Linux
build to install. The config retries twice on CI only — a flake on a laptop is still
a flake worth chasing — and the HTML report and traces are uploaded as artefacts on
failure, without which a CI-only failure cannot be diagnosed.
