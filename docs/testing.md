# Testing

## Commands

| Command | Does |
| --- | --- |
| `bun run check` | the gate: Biome (formatting, lint, import order) + `tsc --noEmit` |
| `bun run fix` | fix everything Biome can: formatting, lint, import order |
| `bun run format` / `format:check` | formatting only, rewrite or verify |
| `bun run lint` / `lint:fix` | lint only, verify or fix |
| `bun run typecheck` | `tsc --noEmit` across the workspace |
| `bun run check:modules` | verify the vendored backoffice links in a browser |
| `bun run test` | the whole suite against SQLite, in parallel shards (below); name files and only those run, in parallel too |
| `bun run test:sqlite` / `test:postgres` | pin the dialect explicitly; `test:postgres` starts the `db` container first |
| `bun run test:all` | both dialects in sequence — the real gate |
| `bun run docker:test` / `docker:test:sqlite` / `docker:test:postgres` / `docker:test:all` | the same four, inside a container over the mounted source |
| `bun run docker:test:first` | the SQLite suite in a container, the test files changed since `main` first; a failure there stops the run |
| `bun run docker:test:affected` | the unit tests the change since `main` is likeliest to break, 40 at most, in a container on SQLite; `--list` prints them with why and runs nothing, `--most <n>` changes the limit |
| `bun run test:integration` / `docker:test:integration` | the CLI suites: creating a site, content transfer, a split deployment and the upgrade, spawned per step |
| `bun run smoke:next --next 15\|16 [--template next\|demo/harbourstone-next]` | the Next.js front end (story 208): the packages packed as they publish, a site scaffolded under `output/`, its CMS and its built app answering real requests; CI runs both majors and both templates. On the Harbourstone it opens the shop, search and contact pages and what they ask for in the browser (story 712). `--analytics` adds, in Chromium, story 626's checks (visits counted by a stand-in Plausible), a click and a save in the preview window with the app in it (story 827, `tests/browser/app-preview.ts`), the shop's sort, the search and the contact form, and fails on any 500 the browser is answered; which then needs Playwright's Chromium. Any `DYNAMIC_SERVER_USAGE` the app logs fails the run. Needs Node.js |
| `bun run smoke:spa [--keep]` | the single-page Harbourstone (story 347): the delivery client packed as it publishes, `demo/harbourstone-spa` scaffolded under `output/`, its static build served beside its CMS, and Chromium following links, going back and forward, opening an address directly, sending the contact form, signing a member in and out and opening a draft by preview token; CI runs it. `--analytics` adds story 626's checks of the visits counted. Needs Node.js and Playwright's Chromium |
| `bun run test:load` / `docker:test:load` | concurrent edits on overlapping branches and an invariant pass; CI on a release commit only (`--release` in the last commit's message), and the tag publishes only a commit whose run had it; `--skip-load-tests` beside `--release` skips it |
| `bun run test:sequences` / `docker:test:sequences` | operations one after another, chosen by a seed (story 938, below), for ten minutes or `--minutes <n>`; `--seed <n>` runs one seed again. Each night on both databases, not in CI (story 1033, “Each night”) |
| `bun run test:stops` / `docker:test:stops` | a server killed at moments chosen by a seed (story 952, “A server stopped at a point”), for ten minutes or `--minutes <n>`; `--seed <n>` does one again. Each night, after the sequences |
| `bun run release:lived-in` / `docker:release:lived-in` | a site worked in with an earlier release's command line, upgraded to this commit's release and then finished (story 954): `--from newest` or `one-before`, or `--version <release>`; `--sqlite` for SQLite, else Postgres. CI on a release commit only. [`packaging-and-upgrades.md`](packaging-and-upgrades.md#a-lived-in-site-upgraded) |
| `bun run docker:test:load:memory` | a site on the image a release publishes, held inside a 512 MB container (story 698): part of `docker:test:load`, and of `test:load` wherever docker answers |
| `bun run test:bench` / `docker:test:bench` | a generated 25,000-page site, and a library of a million media items, timed against their budgets; CI on a release commit only, or run small |
| `bun run test:live` / `docker:test:live` | against real outside services, on demand only: a page sent through DeepL and back (story 600). Needs `DEEPL_API_KEY` in `.env`, and spends characters from its allowance; Plausible's Stats API asked for a page's figures and the top pages, and a wrong key refused (story 602), with `PLAUSIBLE_API_KEY` in `.env` and `PLAUSIBLE_SITE` there or given with `-e` (`docker compose run --rm -e PLAUSIBLE_SITE=… cms-test-sqlite bun run test:live`), skipped without them; Google's Analytics Data API asked the same, with a wrong key and a property the account can't read refused, saying what each cost in tokens (story 625), with `GOOGLE_ANALYTICS_KEY`, `GOOGLE_ANALYTICS_PROPERTY_ID` and `GOOGLE_ANALYTICS_MEASUREMENT_ID` in `.env`, skipped without them; no CI run |
| `bun run docker:test:browser` | the browser suite in its own Playwright image, against Chromium |
| `bun run test:accessibility` / `docker:test:accessibility` | axe over every one of Crombolo's own screens in Light, Dark and High contrast, and Tab through each (story 275), on demand only: once per major release; `--grep Dark` for one theme. Not in the browser suite or CI |
| `bun run coverage:api` | implemented vs. total OpenAPI operations |
| `bun run vendor:backoffice` | rebuild `packages/backoffice-dist/dist/` from npm (not committed) |
| `bun run vendor:refresh-static` | re-seed `packages/backoffice-dist/upstream-static/` from `$UMBRACO_SRC` |

**Local runs are sharded.** `bun run test`, `test:sqlite` and `test:postgres`,
and the `cms-test-sqlite` and `cms-test` containers, run
`scripts/test-parallel.ts`: the unit files split into shards of about equal time
by `scripts/test-shard.ts` (the weights CI uses), one `bun test` process each,
side by side. `tests/support/isolate.ts` gives each process its own directories
and Postgres database, so they share nothing. Half the processors, at most six;
`CROMBOLO_TEST_SHARDS=n` sets it, and `1` runs one process. Each shard's output
prints as it finishes, then the totals, each failing test with its file, and any
process that stopped before its totals, which fails the run whatever it exited with.

**Named files are sharded too** (story 796). `bun run test <files>` splits two or more
files the same way, in no more processes than there are files; in a container it is
`docker compose run --rm cms-test-sqlite bun run test <files>` (`cms-test` for Postgres),
not `bun test`, which is always one process. A name is a path or a part of one, taking
each unit test in `tests/` it matches, once; one that matches none is an error and
nothing runs. One file, or any flag but `--timeout` (`-t`, `--rerun-each`,
`--update-snapshots`, `--bail`), stays one plain `bun test` with its output as it comes.
For a failure that depends on the files' order, `CROMBOLO_TEST_SHARDS=1` runs them in
one process.

**A branch's own tests first.** `CROMBOLO_TEST_FIRST` names test files the runner takes
first, in one process; if they fail, the rest are not run, so a broken story fails in
seconds rather than at the end of a full run. `bun run docker:test:first` sets it to the
unit test files changed since `main` (committed on the branch, changed or new in the
tree), then runs the rest sharded as usual; the totals add both. CI's `--shard` jobs
ignore it.

**The tests a change affects** (story 797). `bun run docker:test:affected` picks them on the
host from what differs from `main`, committed or not, and runs them as named files are. The
tests changed on the branch come first, then five that any change can break (`ALWAYS` in
`scripts/test-affected.ts`), then the likeliest, by:

- what changed with the same files in earlier stories, the recent ones counting for more and
  one that changed very many tests for less; a new file goes by others added to its folder;
- the names and quoted text in the change's lines that the test has too, those taken away most;
- what imports a changed file, names it or is called as it is, more where few do;
- for a new migration, the tests that name the one before it, as each that rewinds does.

A change only to docs picks the tests that read docs. Browser and integration files are named
and not run. **It is a help, not a gate:** over the last 30 finished stories it picked 42% of
the existing tests a story had to change, and it had picked 82% and 61% over older ones (story 797
has the figures). A change of a word or a rule used everywhere needs the suite.

**What a test run writes stays in its container.** `cms-test-sqlite` and `cms-test`
mount a volume of their own over `output/` and `.crombolo/`, which `--rm` removes: on
macOS small files took some 20 times longer on the bind mount, and a test that makes
sites two to three times longer. To keep something a run wrote, mount a folder for it.
The browser container still writes to the checkout, where its report is read.

**A SQLite test server starts from a copy.** Each process migrates one database and
keeps its image (`migratedSqlite` in `tests/support/db.ts`), and every in-memory server
or `migratedDb()` starts as a copy of it, as a Postgres run empties a schema already
migrated. A test about migrating itself asks for `freshDb()`.

**CI shards across jobs, then each job across its processes.** SQLite always, and
Postgres on every push to `main` (story 085; a pull request runs SQLite alone), each run as four jobs;
each job runs `bun run test:ci:shard --shard <n>/4`, its share of the files split
again across two processes, so no job runs much past ten minutes (one SQLite job had
grown past half an hour). The shares come from `tests/shard-weights.json`, each
file's seconds on Postgres in CI: `bun run ci:weights <run-id>` rewrites them from
the logs of a run's Postgres jobs, adding up the time each test took, so the shards
stay even as files are added. A whole local Postgres
run can give them too:

```sh
docker compose run --rm -v /tmp/timings:/timings \
  -e CROMBOLO_TEST_TIMINGS=/timings/postgres.json cms-test
bun run ci:weights /tmp/timings/postgres.json
```

**The compose `db` allows 400 connections** (story 231), and CI's test jobs set the same. Six shards side by side,
each with its test sites' pools, their LISTEN connections and the jobs', reached
Postgres's default of 100 and failed in waves with "too many clients". Raising
the server's limit keeps the sites as they are in production and the shard count
as it is; CI never needed it, since each shard there has a server of its own. A
`db` container from before the change needs `docker compose up -d db` to take it.
Locally a Postgres run uses at most four shards, not six: six on one server kept
it busy enough that a different timing-based test failed in each run.

`check` and `fix` are deliberately symmetric: both run Biome's own `check`, which
covers formatting, lint *and* assist actions such as import ordering. Using
`format` + `lint` as the gate would let `fix` change things the gate never
verified — import order was exactly that gap, and 31 files drifted before the
commands were paired up.

`CROMBOLO_DB=sqlite|postgres` selects the dialect, and
`CROMBOLO_POSTGRES_URL` points at the server (see `.env.example`). Individual
Postgres tests skip with a clear message when no server is reachable, so a fresh
clone is never blocked — but note that a skip is not a pass, and `test:all` is the
real gate.

Postgres comes from the compose stack rather than a local install. `test:postgres`
brings the `db` service up, waits for its health check, and runs the suite on the
host against `localhost:5433`.

Every host command has a `:docker` twin that runs the same suite inside a container
over the same mounted source, so the two paths test the same thing: the environment
comes from one anchor in `compose.yaml`, matching what the host scripts export.
`cms-test-sqlite` declares no database and so starts no Postgres; `cms-test` brings
the `db` service up itself. Both sit behind the `test` compose profile, so
`docker compose up` never starts them, and both take a command override —
`docker compose run --rm cms-test-sqlite bun run test tests/redirects.test.ts` runs one
file, and more names run side by side. The container is roughly 50% slower on macOS, because the source is a bind
mount, so the host commands are the ones to work with.

`test:ci` is the one command with no twin, on purpose: it exists so CI can supply the
dialect through job environment, and in a container the dialect is the service you
pick, so `docker:test:sqlite` and `docker:test:postgres` together are that matrix.

The browser suite has its own image, `docker/Dockerfile.browser`: Playwright's
official image with Bun copied in. That base rather than `oven/bun` plus browser
packages, because it pins the whole set of browser system libraries to the Playwright
version — the part that fails obscurely when assembled by hand. Its tag must track
the installed `@playwright/test`, or Playwright rejects the browsers it finds, and
`tests/docker.test.ts` fails if the two drift. It has its own `node_modules` volume
because that image is Debian while the CMS image is Alpine.

**One behaviour differs in the container.** The host run drives installed Google
Chrome (`channel: 'chrome'`, which is what a visitor uses); the container cannot,
because Google publishes no Linux arm64 build — `playwright install chrome` answers
"not supported on Linux Arm64". `CROMBOLO_BROWSER_CHANNEL` selects the channel and
the container sets it empty, which gives Playwright's bundled Chromium. Everything
else about the two runs is the same.

Postgres needs Docker either way; the SQLite half does not.

**The Postgres client tools** are in the CMS image, as `crombolo backup` and `restore` need `pg_dump` as new as the server:
`tests/docker.test.ts` fails if `compose.yaml` moves to a newer one. An image built before they were in it skips every test of a backup on
Postgres; `docker compose build cms-test` brings them.

**Runs side by side share nothing.** `bunfig.toml` preloads
`tests/support/isolate.ts`, which gives every run its own components, media
and logs directories under `output/test-runs/<run>/`, and its own views cache.
A Postgres run also gets its own database, `crombolo_test_<time>_<id>`, made on
`crombolo_test`'s server at the start and dropped at the end. So two containers, a host
and a container run, or one file beside a full suite can all run at once. A
process id was not enough to tell runs apart, because two containers' processes
start from the same small numbers; that is what broke parallel runs before.

**A Postgres run leaves no database behind** (story 1160, `tests/support/run-databases.ts`).
A test that makes a database beside its run's names it after it, `<the run's>_beside` or
`<the run's>_start_<id>`, and a process drops all of its own as it ends.
`scripts/test-parallel.ts` gives its processes one run between them, `<time>_<id>_<n>`, and
once all have ended drops what still has it: also when tests failed, a process was killed, or
the run was stopped with ctrl-C or by `docker stop`. It says how many it couldn't drop, which
fails nothing. What is left when the runner itself is killed, or a plain `bun test` is, a
later run drops once it is six hours old. Only `crombolo_test_<time>_<id>` and names that
begin with it are ever dropped, so another run's databases and a site's own are left alone.

The new-site integration suite stages the starter templates into a directory
of its own and points the CLI at it with `CROMBOLO_TEMPLATES_DIR`, rather than
writing into `packages/cli/templates`, which a unit run beside it lists.

Postgres isolation resets the `public` schema per test rather than creating a
schema per test: `SET search_path` is per-connection and Bun's SQL client pools
connections, so a search_path set by one query does not apply to the next. The
consequence is that files within one run go one at a time against its database,
and that anything else connected to that database while the run goes has its
tables dropped mid-query. Each run's own database, above, keeps runs apart. That is why the stack provisions two
databases: `crombolo` for the CMS and `crombolo_test` for the suite, so a running
CMS container cannot collide with a test run.

A test that needs a clean, current schema asks for `migratedDb()`
(`tests/support/db.ts`), not `freshDb()` followed by a migration. On Postgres it
empties the already-migrated schema in one `TRUNCATE`, the same fast path a
server boot takes, instead of dropping it. Dropping it costs a full migration
there, and another at the next server boot, which then finds nothing migrated.
`freshDb()` is for a test that needs the schema empty: one about migrations
themselves. The 11 files that moved went from 24 s to 15 s on Postgres locally.

## Layers

**Unit** — pure domain logic in `packages/core`: variance resolution, the publish
state machine, permission evaluation, URL segment generation, fallback strategies.
No database.

**Repository** — every `packages/data` repository against a real database, run
twice, once per dialect. Each test gets a fresh migrated database. This layer is
where dialect differences surface, which is why it runs against both from day one
rather than at the end.

**API contract** — each handler exercised through the router, with its response
validated against the schema from `packages/contracts/OpenApi.json`. A response that does
not match its declared schema fails the test, which is the main defence against
R1.

**Conformance** — recorded request sequences that mirror what the real backoffice
does (boot, login, open a tree, edit and publish a document). These catch ordering
and statefulness bugs that per-endpoint tests miss.

**Rendering** — TSX templates rendered against fixture content, asserting on
output HTML and on `value()` fallback behaviour.

**The CLI, end to end** — `tests/integration/*.integration.ts`: the real
commands, spawned per step as a pipeline would, against two databases
standing in for two environments: SQLite, and Postgres for the files where the database
matters. This is the only layer that covers argument
parsing, exit codes and the output somebody actually reads — everything else
calls the functions directly.

- `new-site.integration.ts` — `crombolo init`, then `crombolo start`, in a
  directory of its own: a bare site, one from each starter template. Nothing is
  written by the test, because the point is that what `init` writes is what
  boots. It asserts the holding page a site with nothing published serves, the
  pages a template's content files produce, the order they sit in, and that the image
  bytes the template shipped are the ones the site serves back. `types new` and
  `types property add` are covered here too, against a site with no types at
  all, through to `generate` typing the property they added — and `components
  check|list|new` and `assets list|new`, including a deliberately broken view
  and a template whose file is missing, and `status` both before a site has a
  database and once it is running.
- `hello-world.integration.ts` — an empty directory to a served "Hello, world"
  through the CLI alone (stories 163 and 180): `init`, `types new`, a content
  file and `site apply`, `content publish`, `admin reset-password`, `health`,
  `start`, then the page and a back-office sign-in. Every step runs through the CLI.
- `demo-from-bundle.integration.ts` — a demo in three commands (story 164):
  `init`, `site build` from `sites/harbourstone` and from `--template
  demo/harbourstone`, then `start --bundle`, serving the home page and a
  photograph; started again it imports nothing; a broken content file is refused with
  its file and line.
- `domains.integration.ts` — `domains set`, `list`, `apply`, `undo` and
  `clear` against a site that is serving, including a hostname written by the
  CLI reaching its page over HTTP in a server booted from the file alone, and a
  `${VAR}` left unbound where the environment has not got it.
- `content-transfer.integration.ts` — export, check, import, runs, revert,
  `publish`/`unpublish`, and `--with-blobs` carrying the media bytes into a
  second environment's store.
- `workspaces.integration.ts` — stories `375`–`377` and `380` on a site run with
  `crombolo start`, signed in over HTTP as the back office is: a type, a page and a
  template changed in a workspace and rendered with its own views while the live site
  serves what it did, then published into the live site and its files at once; a conflict
  with Main named, settled and published; Main's later change brought in; a discarded
  workspace leaving nothing behind.
- `change-transfer.integration.ts` — story `383` on two copies of a site, each run
  with `crombolo start`: a change made in a workspace on one is taken over the remote
  protocol, staged on the other and looked at while its live site is unchanged, then
  applied by the staged workspace's publish; a later change to a page the second copy
  edited since is refused, naming the field.
- `workspace-cli.integration.ts` — story `386` with the real command line: a workspace
  changed in a site's folder, checked, pushed to a copy run with `crombolo start` where it waits
  unpublished, and published there, signed in by the device grant.
- `first-boot.integration.ts` — story `080`'s first boot. It covers a production
  start with no password, set up from the browser with `CROMBOLO_SETUP_CODE`
  (which never appears in the output), then restarted. It covers the holding page
  and `/health` while an unreachable database is retried, then the exit. And it
  covers a database rewound to the previous release, refused at start, then
  upgraded by `crombolo upgrade`.
- `upgrade.integration.ts` — three releases of one site laid out as a deploy
  lays them out, a directory each: `upgrade --plan`, `check`, `check --fix`, the
  cut-over, the ledger, the refusals, and the backup restored. It boots each
  release with `crombolo start` and asserts over HTTP, because the guarantee the
  design turns on — the running release keeps serving its own values while the
  next one's data work is prepared underneath it — needs two node states and a
  request, not one process calling functions.
- `refused-start.integration.ts` — story `975`'s development start. A change that would lose what
  items hold is refused as it is saved and at the next start, naming them, and each command the message
  gives is run on that site while no server runs. A removed type with an item is tried the same way.

- `server-roles.integration.ts` — a split deployment as separate processes: the api node
  migrates and a web node refuses until it has, each answers only for what it serves, and a
  publish or unpublish on the api node reaches every web node. A publish scheduled with
  `content publish --at` goes live on every web node at its time; on Postgres the api node
  leaves its jobs to a worker started with `CROMBOLO_ROLE=worker` (story 223), which
  refuses a bundle and answers `/health` alone, so the worker publishes it.
- `remote-deploy.integration.ts` — `pull`, `push` and `site deploy` between two running
  sites, signed in as a CI job; a push to a site that holds pushes for approval waits until
  its administrator, signed in as themselves, runs `remote approve`, which the job cannot;
  and a `pull --lazy-media` that brings no media files, which `media fetch` then fetches
  once.
- `workflows.integration.ts` — approvals per workspace (story 686) through the folder's
  command line beside a site run with `crombolo start`, each step spawned as the person taking
  it, signed in by the device grant through the running site (`support/started-site.ts`): a
  covered change refused in Main and made in a workspace, sent, marked and approved through a
  branch's two stages, published and served, its change naming who approved; sent back with a
  rejected mark and sent again; two workflows on one workspace, one sending all of it back; a
  publisher's skip allowed and refused; an administrator's publish without approval, refused
  without a reason; a media workflow over a workspace of media only; a group's permission taken
  away, refused until `--new-owner`, the waiting workspace then published as the new owner; and an
  import carrying a covered page sent for approval as a change
  (story 695). The approval webhook hears each
  step.
- `no-workflows.integration.ts` — the negative case (story 686), run on a site that never set a
  workflow up and on one whose workflows are set up but turned off (story 687): content made,
  saved, published, scheduled, moved and deleted in Main, media added there, a workspace published
  with no send, a group's rights changed with no new owner asked, nothing of approvals in
  `workspace status`, `inbox`, `approvals list` or `upgrade check`, no approval webhook raised
  while publishing is heard, and `site apply` and `site import` writing every page.
- `actions-workspaces.integration.ts` — server actions in workspaces (story 735) through the
  folder's command line beside a site run with `crombolo start`, and visitors with no script
  who post its forms as the page drew them (`support/visitor.ts`), each workspace on a host of
  its own: an action changed with its form, following Main, published, refused where Main would not
  load or without Code, and approved; the signed field forged, crossed and discarded; what a
  developer wrapped performed on the live site alone, from an action, a route, a page and a job;
  a visit's scratch store, and a journey from registering to a members-only page; a checkout's
  temporary order, a workspace's islands and a used preview link; `components list --actions` and
  `components intercept`; and the same site started again with a rule of its own. What is really
  sent, and what the sample shop is asked, are written to files the test reads.
- `no-interceptions.integration.ts` — the negative case (story 735): a site that wraps nothing
  and gives no rule. Its members, pages, form entries and e-mail are real from the live site and
  from Main's preview, with no card, cookie, warning, log line, temporary record or scratch store.
- `restart-processes.integration.ts` — story `818`: a site restarted several times with a workspace
  open has as many processes after each restart, none of them finished, on a small instance too; a
  workspace's process that ignores being asked to end holds up neither a restart nor a stop; and
  a server killed outright leaves none running. The test takes in what a server leaves, as a
  container's first process does. Linux only.
- `forms.integration.ts` — a form from making it to its entry (story 753), posted by visitors with no
  script: one made with commands, refused with its answers kept and then sent; three steps, each
  checked as the page's script asks, one skipped by a condition; one over a member type, with fields
  it does not name added to its post; an entry a plain action keeps; one approved, one rejected and one
  whose next step failed and was tried again, its last try brought forward in the database, as they are
  minutes apart; a form's type, markup and action changed in a workspace, then published; one an app
  reads and sends; one with an extension's field and function (`tests/support/forms-extension.ts`), closed
  while the extension is off; an entry deleted with its upload, and no answer of it in any table, what waited for it
  not sent; and a site as 0.108.0 left it, a `.form.ts`, a handler and an entry waiting,
  refused at start, converted by `crombolo upgrade check --fix` and sent again. What is sent is written to a file the test reads.
- `routes.integration.ts` — a site's own server code (story 773), on a site it changes while it runs:
  a route made with a command, changed and answering as changed; one changed with the island that
  calls it in a workspace, tried, approved and live; one taken away while a template still names it, where the
  publish stops until told; middleware in order, turned off and on; one made in a workspace, redirecting there alone,
  published and turned off; one that throws there, the live site untouched; what `after()` runs once
  the answer has gone, and one that fails counted; and a site as 0.109.0 left it, its routes in its
  config, refused at start, converted by `crombolo upgrade check --fix` and answering at the same addresses.
- `from-packages.integration.ts` — every demo template from packed packages and a global
  CLI (story 536); Harbourstone's redirects extension, installed in a root of its own,
  stores a rule an administrator adds through its route, and the started site follows it.

They are named `*.integration.ts` rather than `*.test.ts`, so `bun test` does not
collect them and a local run stays fast; `bun run test:integration` runs them
(note the `./` in the script — Bun treats a filename without `.test` or `.spec`
as a filter unless the path is explicit), and CI runs them on every push. Unlike
the browser suite they are not gated on a commit message: they take seconds, so
there is no reason to make them opt-in.

**What a test leaves behind** — `expectUndamaged(harness)` (`tests/support/undamaged.ts`, story `940`) runs what `crombolo content check` runs
over the test's site and fails with each finding in words. Call it at the end of a test, before the site closes; a second argument lets through what
the test does on purpose. `operationsSite()`'s `close()` calls it, so the tests of workspace operations all do.

**Concurrency under load** — `tests/load/concurrency.load.ts` (story `081`):
writers issue a seeded mix of saves, publishes, unpublishes, moves, sorts,
trashes, restores, deletes and creates against shared, overlapping branches.
On Postgres they are split across two nodes sharing the database. Afterwards:

- `checkTreeInvariants` (`packages/data/src/tree-invariants.ts`) finds no
  broken rule: every parent exists, paths and levels agree with the parent, a
  trashed branch sits wholly under the bin, siblings have distinct sort orders,
  a page has one current version, and a published page has one published
  version and is not trashed. The check is a pure function over rows, so each
  rule has a unit test in `tests/concurrency.test.ts` with hand-built rows.
- Every save that answered 200 is in its page's history, and each page's
  current name and value come from the same save: nothing was lost.
- No request answered 500 or 503: nothing deadlocked or ran out its wait.
- Each node, once it has polled, serves exactly the pages the database
  publishes.

`bun test` does not collect `*.load.ts`. CI runs it on both dialects on a
release commit, at 1,500 operations. `CROMBOLO_LOAD_OPS`,
`CROMBOLO_LOAD_WRITERS` and `CROMBOLO_LOAD_SEED` scale a run and replay one;
the seed is printed with each run. Its first runs found three faults that need
no concurrency at all — trashing kept a page's old path, so restoring an
ancestor reached into the bin; moving a page out of the bin left it trashed;
and trashed pages shared sort orders in the bin.

**A site short of memory** — `tests/load/memory-shed.load.ts` (story `699`): the same image and
`CappedSite`, with 1 GB and no swap, so there is room above the shed threshold to go on working in.
A process beside the site (`press`) takes memory until the container holds what the test asks, and
the test sees it warn, give up its preview, recover, restart itself once under
`--restart unless-stopped`, and be held back within the hour, with a visitor's requests answered and
edits saved throughout; then that one over from its start, and one with no supervisor named, never
restart. `CROMBOLO_MEMORY_RESTART_MINUTES=0.5` stands in for the five minutes; the minute a recovery
takes is the real one. About six and a half minutes. That a request in hand is answered before the site
leaves is `tests/integration/restart.integration.ts`'s last test, where a refused connection can be
told from a lost one.

**A site within 512 MB** — `tests/load/memory-512.load.ts` (story `698`): the smallest instance a
site must run in. It builds the image a release publishes from this checkout (`image:build`), and on
it, as an operator's pipeline would, the Harbourstone demo with its redirects extension made up to
1,000 pages and 200 media items (`support/memory-site.ts`). `CappedSite` (`support/capped-site.ts`)
starts it with `docker run --memory 512m --memory-swap 512m` and drives it over HTTP from outside,
so the limit is the kernel's and holds the server, SQLite, the supervisor, the extension's Deno
process and a workspace's renderer together. Anything the kernel kills fails the test, naming the
step, as does a step past its budget.

- **Where it runs.** It needs docker rather than running inside it: a container started from a test
  container would want the docker socket mounted there and every path translated. So
  `docker:test:load` runs it last, from the host, and in CI the `load (sqlite)` job's `test:load`
  runs it on the runner, on a release push. In a test container it says why it is skipped, and on
  Postgres too: the database is then outside the limit, so SQLite is the harder case. About a
  minute and a quarter, most of it building the image.
- **The figures,** for each step, in MB:
  - *peak*: the cgroup's `memory.peak`, or the most seen in the step where the step did not raise
    it. It counts the page cache, which the kernel gives back when asked, so it reaches the limit on
    a site that fits and has no budget;
  - *held*: the most of it the kernel could not give back (all but file cache and reclaimable slab),
    sampled ten times a second. This is what the limit kills for;
  - *resident* and *heap*: the server's own report, its resident memory and what its heap has
    reserved, once a second (`CROMBOLO_HEAP_INTERVAL_SECONDS`). No status route answers these.
- **The budgets** are the most measured in nine runs (eight of the last step; six where story `821` or `819` lowered one), plus 15% for *held* and 25% for the server's
  two, which a sample a second may catch or miss, rounded up to 5. There is no further margin.
  *Held* varied by under 7% between runs, and on a container pinned to one CPU or four it was the
  same or up to 12% less.

Measured 2026-12-21, docker on an Apple silicon machine (arm64, 14 CPUs, 8 GB for docker);
each figure is the most seen, with its budget:

| Step | Peak | Held | Resident | Heap |
| --- | --- | --- | --- | --- |
| first start | 444 | 308 of 355 | 290 of 365 | 112 of 140 |
| restart | 444 | 235 of 275 | 326 of 405 | 177 of 220 |
| 2,000 page requests | 243 | 235 of 275 | 239 of 300 | 90 of 115 |
| back office | 393 | 371 of 430 | 354 of 445 | 192 of 240 |
| workspace of ten pages | 283 | 249 of 290 | 262 of 330 | 108 of 135 |
| site import | 426 | 351 of 405 | 362 of 455 | 144 of 180 |
| published cache rebuild | 341 | 273 of 315 | 286 of 360 | 116 of 145 |
| an extension's screen and a workspace's page | 416 | 335 of 390 | 268 of 340 | 112 of 135 |
| `crombolo restart`, once used | 436 | 374 of 435 | 317 of 400 | 140 of 175 |

Three of the server's figures are from CI's first run of this test, on x64, 2026-12-22, which held less
than the Mac at every step and had more resident at those three: their budgets are 25% over them by the
same rule. The server's figures for the two restarts are from two CI runs on 2026-12-23, on runners a
third or more slower: a start that takes longer has a sample land in it, where a quick one is missed.
What they held was as before.

Since story `755` that step builds the workspace's islands too, and the test checks that it did once
every step is measured, since looking before the restart raised the heap read after it. In six runs
on 2026-12-22 that step held 371 to 397, and the site was never close to its limit. Story `822` took a
third off the workspace's process: the step's row is from three runs on 2026-12-25, which held 336 to
342, and its budget for *held* came down from 500 by the same rule.

Story `821` loads three parts of the server when first needed (`development.md`, "Loaded when first needed"). The
test on the commit before it and with it, one after the other with nothing else running, 2026-12-25, three runs and
six:

| Step | Held before | Held after |
| --- | --- | --- |
| first start | 393 to 410 | 393 to 407 |
| restart | 332 to 340 | 304 to 326 |
| 2,000 page requests | 253 | 235 to 240 |
| back office | 387 to 395 | 361 to 371 |
| workspace of ten pages | 259 to 260 | 233 to 271 |
| site import | 388 to 390 | 374 to 393 |
| published cache rebuild | 282 to 288 | 266 to 276 |
| an extension's screen and a workspace's page | 337 to 343 | 316 to 335 |
| `crombolo restart`, once used | 373 to 390 | 350 to 374 |

A budget came down where the same rule gives less than it was. The rest stay: most steps had come to hold more than
when their budgets were set, and the restarts' figures for the server, and two of its resident ones, are CI's.
The site quiet, 20 seconds after a restart and one page, three starts each: it held 164 to 169 before and 154 or 155
after; with Tailwind off, 154 to 158 and 142 to 144. Of those 12 MB the assistant's tools are 11, Tailwind about 2, and
the signature checks nothing that could be told from the difference between two starts.

Story `819` lowered the first start, the restart and the site import, whose rows above are its six runs on 2026-12-25
(the restart's two figures for the server are still CI's). Three runs before it and six after, MB held:

| Step | Held before | Held after |
| --- | --- | --- |
| first start | 387 to 397 | 285 to 308 |
| restart | 326 to 328 | 225 to 235 |
| site import | 379 to 395 | 330 to 351 |

`CROMBOLO_MEMORY_SITE_PAGES` makes the site another size, to measure one: 3,000 pages are in `operations.md`, "The memory a
site needs". The budgets are for 1,000.

Before story `698` it did not fit: the first start held 490 MB, and the last step was killed.

**Large-site budgets** — `tests/load/large-site.bench.ts` (stories `086` and
`175`): a site generated through the repository, as a real one is made, every
page created and published, with one wide section of siblings and a media
library — then timed against its budgets. `CROMBOLO_BENCH_SIZE` picks Small
(1,000 pages), Medium (25,000 pages in three cultures, the default) or Large
(100,000 pages in three cultures). It measures the tree, cache memory and
rebuild peak, the rebuild and the queries it costs a slice, warm and cold
renders, renders during a rebuild, and publishes and renders through two minutes of
publishing and through a burst. Every answer is checked: a publish that is refused
is quick, and would pass for a fast one (story `945`). The sizes, budgets and the latest numbers on
both engines are in [performance](performance.md), "Measured workloads".

Every measurement is printed against its budget, and the run fails only past
twice the budget (`CROMBOLO_BENCH_MARGIN`), so a noisy shared runner does not
block a release while a real regression does. Neither `bun test` nor
`test:load` collects `*.bench.ts`; `bun run test:bench` runs it, and CI on a release
commit (`--release`) runs Small and Medium on both dialects; Large runs weekly and on demand
(`.github/workflows/bench-large.yml`). `CROMBOLO_BENCH_PAGES`, `_MEDIA`, `_WIDE` and
`_SAMPLES` scale it: locally, run it small to check it works, and leave the full
size to the release run.

Large takes long enough to need limits of its own. Generating it takes about an
hour on Postgres and two and a half on SQLite, longer than a sign-in
lasts, so the benchmark signs in again before it measures. The generation
hook allows 2.5 hours and each test 30 minutes. SQLite's generation is
synchronous underneath, so no timer fires during it, and the job's 180-minute
`timeout-minutes` is what bounds a hung run.

What the budgets made fast: a page of the tree was about eleven queries an item,
because each item loaded the whole editing aggregate, values and schedules
included; it is now four queries a page. A cache rebuild was three queries a
published node and about nine a media item; it now reads in slices of 500 and
looks each content type up once. Readers arriving while the cache builds share
the one build, rather than each starting their own. What stays per-item is held
to that in `tests/large-site-paths.test.ts`, which counts the statements a page
of three and a page of thirty cost and expects the same number.

**Media at scale** — story `197`. Two tests, one small enough for every run:

- `tests/media-scale.test.ts`, in the default suite on both dialects: 20,000
  media items made in SQL (`tests/support/media-library.ts`;
  `CROMBOLO_MEDIA_SCALE_ITEMS` changes the size) behind one page. It holds the
  shape rather than a time: the page snapshot reads no media; every query that
  reads media by key, by address or a page of a folder has no whole-table scan
  of `node`, `content`, `content_version` or `property_value` in its plan
  (`EXPLAIN QUERY PLAN` on SQLite, `EXPLAIN` on Postgres); the media cache stays
  within a 1 MB budget after 6,000 reads; and the Delivery API pages the folder.
- `tests/load/media-library.bench.ts`, in `test:bench` with the large-site
  budgets: a million items, then 10,000 uploads through the API into the same
  folder while pages are served, which must not rebuild the page snapshot.
  `CROMBOLO_BENCH_LIBRARY` and `CROMBOLO_BENCH_UPLOADS` scale it.
- `tests/load/language-setting.bench.ts`, in `test:bench`: a property made to vary by language
  and back, then its type, on 10,000 pages in three languages (`CROMBOLO_BENCH_PAGES`). It prints the times,
  which [`data-model.md`](data-model.md) holds, and has no budget.
- `tests/load/type-saves.bench.ts`, in `test:bench`: one type saved, staged and published on sites of 10, 50 and 200 types (story 1101). Its figures and budgets are in
  [performance](performance.md#saving-and-publishing-a-type).
- `tests/load/content-check.bench.ts`, in `test:bench`: `crombolo content check` over 2,000 items (story 940), its time, the memory it takes
  and how long a save beside it waits. `CROMBOLO_BENCH_CHECK_ITEMS` sets another number.
- `tests/load/affected-items.bench.ts`, in `test:bench`: what a publish's plan takes from pages (story 832), counted on
  100,000 pages (`CROMBOLO_BENCH_PAGES`) in three languages, half of them holding 12 blocks.
  On SQLite one change took 0.6 to 1.4 seconds, and all seven measured together 2.0 seconds, 104 MB and 334 queries.
  Its budgets are 30 seconds and 200 MB.

| Path, with 1,000,000 media items | Budget | SQLite | Postgres |
| --- | --- | --- | --- |
| the page snapshot build | 1 s | 1.2 ms | 5.5 ms |
| the first page render, three items looked up | 500 ms | 10.4 ms | 12.8 ms |
| a page render, the items held | 50 ms | 0.9 ms | 1.6 ms |
| a file served | 50 ms | 1.6 ms (3.8 ms, 2026-11-03) | 2.3 ms (7.1 ms) |
| the Delivery API's last page of the folder (`skip` 999,990) | 1 s on SQLite, 2 s on Postgres | 143 ms | 640 ms |
| heap growth while serving | 200 MB | 1.5 MB | 1.5 MB |
| 10,000 uploads while pages are served | no snapshot rebuild | none; 195 s, 20,420 pages served | none; 140 s, 58,946 pages served |

Measured 2026-10-28 in the Docker test services on a developer machine.

**The Media section at scale** — story `246`, in the same benchmark: a folder of
a million files, a 100,000-item folder moved, trashed and emptied, and
`tests/media-scale.test.ts`, `media-scale-collection.test.ts` and
`media-scale-moves.test.ts` holding the query plans and statement counts on
every run.

| Path, with 1,000,000 media items | Budget | SQLite | Postgres |
| --- | --- | --- | --- |
| the tree, a folder's first page | 200 ms | 40 ms | 63 ms |
| the tree, its last page | 1 s on SQLite, 2 s on Postgres | 78 ms | 692 ms |
| the tree opened at a file near the end | 500 ms | 219 ms | 52 ms |
| the folder view, first page | 500 ms | 67 ms | 80 ms |
| the folder view, last page | 1 s on SQLite, 2 s on Postgres | 262 ms | 567 ms |
| the folder view, filtered | 1.5 s | 529 ms | 678 ms |
| the folder view, sorted by name | 3 s | 290 ms | 282 ms |
| search | 1.5 s | 331 ms | 190 ms |
| moving a 100,000-item folder | 1 s on SQLite, 3 s on Postgres | 146 ms | 1.6 s |
| trashing it: the request | 1 s | 7 ms | 52 ms |
| trashing it: the job | 5 s on SQLite, 15 s on Postgres | 0.7 s | 4.8 s |
| emptying the bin of it: the job | 10 s on SQLite, 60 s on Postgres | 6.0 s | 33.6 s |

Measured 2026-11-03, after two fixes the measuring found: a file's access rule
was found by matching its path against every node, and every item's load built
its published version from every published version in the site. With them, a
file is served in 4 ms on SQLite (50 ms before) and an item loads in 0.6 ms
(13.5 ms).
Generating the library took 8 s on SQLite and 69 s on Postgres. The Delivery
API's time is the count of the folder's children and an `OFFSET` near its end;
a page near the start is a few milliseconds. The cache's estimate of a
generated image is about 850 bytes, so the default 64 MB budget holds some
tens of thousands of items. The upload run found that a new item's sort order
was read across every sibling, a second an upload at this size; it is now read
off the end of `ix_node_parent_sort`.

Writing the transfer suite found two things the unit tests could not: `content
check` printed a failed integrity hash and then exited 0, so a half-copied bundle
passed the gate and could be imported; and it pinned the *messages* the commands
print, which is what a person has to act on.

**Value model** — `tests/values.test.ts` pins the append-only invariants at the
data layer, against both dialects: only changed values append, cleared values
are versions, published reads are as-of the publish event, as-of-schema-state
reads hide newer conversions, and write gating refuses a node behind the
current state while a prepared state gates nothing.

**Schema core** — `tests/schema.test.ts`: strict parsing with located errors,
parse⇄write round-trips held byte-for-byte, every validator rule, directory
loading, and a hash that ignores order, whitespace and comments. Pure; no
database. Writing it caught the test masking itself: a duplicate alias in the
fixture shadowed the composing type in the validator's map, hiding the cycle it
was meant to find — the validator now takes the first occurrence.

**Schema sync** — `tests/schema-sync.test.ts`, both dialects: a fresh apply,
idempotence, older files skipping into compatibility mode, the version-bump rule
(applies in development, refuses in production), production refusing files
without keys and accepting them after write-back, retirement keeping every value
and revival returning the same key, deletion safety with `--force-retire-types`,
data types by alias, compositions and allowed children resolving across files in
any order, a dry run that rolls back, and export reproducing the synced files
byte-for-byte. Writing it found Postgres refusing a nested `BEGIN`: the sync's
transaction wraps repository saves that open their own, so the Postgres driver
now joins an enclosing transaction the way the SQLite one already did.

**Schema at boot** — `tests/schema-boot.test.ts`, through `createServer`: the
type from `schema/` exists with its template row and its derived key, the file left keyless, a page
publishes and renders through the view; a content type saved in the backoffice
appears as a canonical file and disappears with it, and a read-only environment
answers 409 naming the file; removing a type file while content exists throws
`SchemaBootError`; a broken file names its location. Postgres only: two servers
on one database.

**Framework migrations** — `tests/migrations.test.ts`: the contract lint (an
expand from an earlier release, named), the ledger per step, the recorded plan
(DDL captured, nothing run, a data-reading step reported unplannable), the
newer-database refusal by name, schema operations on both dialects, production
refusing to boot with steps pending while a fresh database installs, and the
SQLite copy / Postgres dump-or-promise backup rule.

**Pending elements** — `tests/pending.test.ts`: the one comparison, then the
full loop at the data layer — a mandatory property created under a prepared
state is editable, not required and not rendered on the old node, required and
rendered on the new one, and the cut-over flips the old node to read-only; a
type with `since` in its file is hidden from the create menu on every node
below that version.

**Check, fix, upgrade** — `tests/upgrade.test.ts`: the two exit scenarios of story `014`
in full (a rename with a value migration across two databases with different
content; a required property plus three breaking values through check →
refuse → fix → resolve in the live editor → fix again → upgrade), the policy
and `--force`, `--set`, and an old server instance serving reads through a
cut-over then answering 503 and 409. The scenarios found two things worth
having found: a prepared sync must defer retirement and mandatory flips, not
just editor changes; and an old node re-saving an unchanged value must not
supersede a conversion it cannot see.

**Dashboard** — `tests/dashboard.test.ts`: the framework package in the
manifests with its modules served under the backoffice mount, the report
endpoint refusing without a session and filled by a development boot, and
production boot refusing a change that needs data work while rolling out an
additive one.

**Permissions and the 501 log** — `tests/permissions.test.ts`: the
administrator's fallback permissions are Umbraco's admin set (Create and
Publish included); migration 007 backfills a database seeded without them;
the development log records each missing operation once and counts repeats,
and is absent in production.

**Built-in media types** — `tests/built-in-media-types.test.ts`: the system
three are Umbraco's key for key (group, properties, data types, list view),
refuse deletion and renaming, and show as undeletable in the tree; the four
site types arrive from the scaffolded files with Umbraco's group keys and are
deletable; Folder allows all seven, or only the system three when the site
has none of the others; export writes no file for an unchanged system type
and one once it is changed (a valid override); a file taking a system alias
with another key is refused; an older database gains missing built-ins once.

**Member types** — `tests/member-types.test.ts`: per-property visibility and
sensitivity kept through save, update and the `[member-type]` file;
compositions keyed `memberType`, the tree, items, search, configuration,
folders and moves; kept apart from other kinds; a file syncing at boot; the
member-only keys refused elsewhere.

**Members** — `tests/members.test.ts`: create, read, change and delete with
groups; the values a member type declares; a duplicate username or e-mail refused
whatever the casing, and a member keeping its own on save; a create with nothing
to identify it, and an unknown member type; the collection filtered by type,
group, approval, lockout and text, and ordered both ways; the three lookups a
picker makes, including one limited to a member type; a sensitive property
withheld from a user outside the Sensitive data group and returned to one inside
it; both validate calls agreeing with the save.

**Public access and member sign-in** — `tests/public-access.test.ts`: an entry
created, read back with its group resolved, replaced and removed; a named member
resolving and a descendant reporting it is protected above; a rule naming both
kinds refused as ambiguous and one naming neither as empty. Then the part that
matters — **the body served at a protected URL**: the login page for an anonymous
visitor, the error page for a signed-in outsider, the page itself for a member of
the group, with the URL never changing; protection inherited by descendants; a
login page inside the branch it protects still rendering. Plus sign-in refusing
bad credentials, locking out after `maxFailedPasswordAttempts` and ending the
session it had; a password change ending every session; registration refused
until the site turns it on, then creating a member in its default groups; a form
post redirecting where a fetch gets JSON; and a `returnUrl` that leaves the site
being ignored.

Two things this suite is careful about, both learned the hard way here: the
member's cookies are kept out of the harness's jar (which carries the *editor's*
session, and would otherwise absorb the member's), and a port constructed in a
test is given the server's schema state — without it, values of properties the
node does not know about are not read at all, and an assertion about them quietly
passes for the wrong reason.

**Media storage** — `tests/media-store.test.ts`: the whole media library —
upload, place, serve, crop, redirect, delete — driven against a store backed by a
`Map`, with no file system behind it. If that works, S3 and Azure are a matter of
talking to the service rather than of fitting in. Plus the key-safety rules (what
may not climb out of the store), a variant cache keyed by the source's etag so a
replaced original invalidates its crops, temporary uploads placed by a *different*
store instance over the same backing store (two nodes behind a load balancer), the
file system store's root containment and empty-folder pruning, and the store the
environment builds for each of `filesystem`, `s3`, `azure` and a mistyped value.

**Redirects** — `tests/redirects.test.ts`: the tracker first — a rename 301ing the
old URL with the query string carried and the no-store headers Umbraco sends; a
move redirecting the branch below it; re-ordering the roots redirecting the page
that stops being `/`; two renames in a row leaving the *oldest* URL
resolving to where the page is now, which is what a document-keyed rule buys; a
reverted rename leaving the live URL alone and no rule behind it; nothing recorded
with `trackRedirects: false`; a hostname scoping a rule to one of two sites that
both have `/about`; one culture redirected while the other is untouched. Then the
configured rules — exact, subtree and regular-expression patterns, a `{ document }`
target following a rename and going quiet once the page is unpublished, a live page
beating a rule for its own URL until that page is retired, the boot sync removing a
rule dropped from config, and the API refusing to delete a configured rule (409)
while deleting a tracked one.

The one that earned its keep: every tracker test failed at first, because `commit`
reads the *new* routes from the cache and so rebuilds the snapshot a moment before
writing the rule into it. The rule existed in the database and answered nothing.
Reading and writing the same cached derivation in one operation is the shape to
watch for — the fix is that `commit` drops the cache after it writes.

**Elements** — `tests/elements.test.ts`: the Library section end to end. What the
create dialog reads (`document-type/allowed-in-library`, which offers a type only
when it is both an element type and flagged for the library); the tree mixing folders
and elements, with a folder reporting no type and a `NotCreated` variant; ancestors,
siblings, item and folder-item lookups, search; the editor round trip and its
configuration; the rule that a **draft may leave a mandatory property empty while
publishing may not** — Umbraco's, and the one documents already follow — with the
same JSON-path errors; publish, the published read against a newer draft, unpublish;
create-and-publish refusing before it creates anything; move, copy, folder move, and
the below-itself refusals; the bin through trash, list, original parent, restore and
empty; a trashed folder taking its branch unpublished with it; versions, a version
read back, rollback and prevent-cleanup; the audit log; and the reference endpoints
answering rather than 501ing.

Then the rendering half: a page picking two elements renders both in the order
picked, with their own values and type; unpublishing one drops it from the page and
publishing it again brings it back; a draft edit does not reach the page but a
publish does; trashing drops it; and a deleted pick leaves no gap in the array. Plus
`crombolo generate` narrowing a picker to `Array<TypedElement<Quote>>` for one
allowed type and `Array<TypedElement<Quote> | TypedElement<Aside>>` for two — that
last assertion exists because `A | B[]` binds as `A | (B[])`, which the generator got
wrong first time.

That suite found the one real defect in the package, and it was in the migration
rather than the feature: adding the `-22` recycle-bin node unconditionally made
`seedContent` — which only seeds while `node` is empty — skip the entire seed, so no
data types existed and every content type failed to resolve. 40 tests across the
suite went red, none of them about elements. The fix guards the insert with
`FROM node`, and `bun run docker:test:sqlite` on a clean database is what proves it.

**The create dialog's chain** — `tests/documents.test.ts` "the create dialog under a
page reads its type's allowed children, not the root set". Three calls in order:
`item/document` gives the parent's content type, that type's `allowed-children` is
what the dialog offers, and `allowed-at-root` is deliberately a different list. If
the item response ever stopped carrying `documentType`, the client falls back to the
root set — so a page-only child type would silently vanish from the dialog while
every endpoint still answered correctly. That is the failure this pins, and it is
invisible from any one endpoint.

**Server events** — `tests/server-events.test.ts`: the live-update WebSocket's
SignalR handshake, invocations and close over a real socket; the upgrade
refused without a session and for an unsupported protocol; tree ancestors
answering `[]` for a missing id, as Umbraco does.

**Media types** — `tests/media-types.test.ts`: a save reads back in the
media-type shape and writes `components/media-types/<alias>.type.ts`; update and delete follow the file; allowed children,
compositions (keyed `mediaType`), allowed parents, composition references,
the tree, items, search, configuration, folders and moves; media and
content types kept apart but sharing one alias space; a file syncing at
boot; `templates` rejected in a media-type file.

**Settings section** — `tests/settings.test.ts`: document-type configuration,
batch, search, allowed parents, composition references and the available-
compositions rules (never itself, never a type that uses it, never a type with
compositions of its own, element types see only element types, alias clashes
flagged); folders as a tree with `foldersOnly`, siblings, ancestors, rename,
move and the non-empty refusal, with the `folder` key following in the files
and the sync creating a path a file names; copy; "create template" writing
the view and attaching it; the editor picker's filter, data-type search,
referenced-by, the data type's file (and the built-in's only once changed),
in-use refusal, folders/copy/move; the template tree by `layout`; languages
CRUD with `languages.ts` following; and every Settings tree answering.

**Users and permissions** — `tests/users.test.ts`: user CRUD with Umbraco's
validation and derived states; list and filter; update with start nodes and
the calculated result; disable (which signs the user out), enable, unlock,
delete only without login history, never yourself; passwords (your own needs
the old one, an admin's change signs the user out, reset shows a new one);
the current user's language, avatar (images only),
two-factor and login providers; API users' client credentials and the
`client_credentials` grant; invitations refused without a sender, and with
one the link verified, used once, and followed by a sign-in; the forgotten-
password link; user data kept per user; groups with sections, languages,
start nodes and every permission shape round-tripped, system groups protected,
members added and removed, the admin group never emptied; sections gating
whole areas; only admins touching admins; a non-admin handing out only their
own groups; and the exit — a restricted editor's tree, reads, writes and
per-node verbs. `tests/authorization.test.ts` pins the pure rules: path
access, per-node verb calculation, start-node combination, password rules,
and the sections each operation demands.

**Variants and the dictionary** — `tests/variants.test.ts`: the story `025` exit
(one culture published, then the other, rendered under two hostnames, the
empty Danish title falling back to English, the dictionary in each culture,
children routed by their culture's name, URLs per culture, publishing one
culture leaving the other's published values alone, unpublishing a culture
and then the mandatory one); mandatory languages and uncreated variants
refused; a group limited to English refused Danish; no segments offered.
`tests/dictionary.test.ts`: CRUD, the list and tree, moves never below
itself, deleting a branch, and `.udt` export and import (and the `.udt`
reader and writer escaping).

**File-system areas** — `tests/file-systems.test.ts`: for partial views,
stylesheets and scripts alike, folders and files created, read, updated,
renamed and deleted by path; names unique, of the area's extension, under a
parent that exists and never escaping the root; the tree (folders first),
ancestors, siblings and items; a non-empty folder kept. Stylesheets and scripts
are served and nothing else from their folders; every snippet saves as a
partial view and compiles.

**The log viewer** — `tests/log-viewer.test.ts`: the filter language against
Umbraco's saved searches and its undefined-never-matches rule, the text-search
fallback, CLEF written and read back rendered as Serilog renders, the files of a
range read and bad lines skipped, level counts, templates, filtering, levels,
ordering, paging, the 100 MB cap (a sparse file) and saved searches.

**The command line, by name** — the unit tests that run a command use `tests/support/command.ts`
(story `776`): `command(args, { cwd, env })` waits for it, `commandBeside` lets a server in the
test's own process answer it, and both return its exit code, output and errors. No file starts
one its own way to get those.

A test file's commands share one process, `command-child.ts`: a start takes about half a second,
and most commands a fiftieth of one. Each command there runs the CLI's own entry point with the CLI's modules,
oclif and the site's files loaded again. The packages under the CLI stay loaded, and what they
keep in a module is put back: `command-state.ts` lists those files and `tests/command.test.ts`
fails when one is missing from it. The environment, folder, exit code, listeners, timers and
globals are put back too, and a command that leaves a file or connection open is the last in its
process. One that has not ended in 90 seconds (`limit`), or that ends its process, fails its own
test by name, and the next has a new process.

These start the real one, in a process of its own:

- a command of each kind, one with `--profile` among them: `command.test.ts`, which holds the
  shared process to the same answers;
- `crombolo start`, its hand-off, signals and shutdown: `cli-first-start`, `cli-handoff`,
  `cli-seed`, `shutting-down`, `site-copy-changes`, and `cli-output`, which has the console log
  on;
- a command that is watched or answered while it runs: `cli-audit` (`audit stream --follow`),
  `cli-local-sign-in` (`login`), and `mcp` in `mcp-stdio`, `mcp-cli` and `form-entries-cli`;
- by the helper's own choice, one given `stdin`, `start` and `mcp`, and one in a folder with a
  `.env` or a `bunfig.toml`, which Bun reads as a process starts;
- everything in `tests/integration/`.

A new test starts the real one, with `own: true`, when it is about how a process starts or ends:
what it reads from its input or terminal, colour, signals, output still being written at exit.
To see whether a failure comes from sharing, run the file with `CROMBOLO_TEST_OWN_START=1`,
which starts every command alone.

**The generated files** — `tests/generate.test.ts`: `bun run generate` on a copy of the checkout
(`tests/support/checkout-copy.ts`), with a command's flag, the API and other sources changed. It
names and puts right each file out of date, stops at a script that fails, and with `--check` writes
nothing, even when it fails or is killed part way. What each file should hold is its own test's
([`development.md`](development.md#generated-files)).

**The command line's docs** — `tests/cli-spec.test.ts`: `docs/cli/clispec.json`
and `docs/cli/commands.md` are what the commands say now, and a deliberate
change runs `bun run generate` and commits the result. It leaves a file already
holding its text alone (story `689`): renamed over on the host, a file is new, and the suite's
container, reading through the bind mount, can find the name gone for a moment (`ENOENT`), so
running it beside a full run made this test fail.
`tests/docs-commands.test.ts`: every `crombolo` command line in the Crombolo
demo's docs names a command the CLI has and only flags that command takes,
with continued lines, quotes and comments read as a shell reads them.
`tests/docs-site.test.ts` reads the walkthroughs as stages of steps with ids
matching the body's headings, and checks that each starts from one that sets up a
site, says its way and what every command will show, and has Spanish of the same
steps and code. `tests/walkthrough.test.tsx` renders the island that shows those
steps one at a time.

### Shopify

`tests/shopify.test.ts` replays answers recorded from a real development store, with nothing of a
person's in them. How to record them again is in [`commerce.md`](commerce.md#its-tests).

### DeepL

`tests/deepl.test.ts` checks the connector against recorded answers. `tests/live/translation-deepl.live.ts`
sends a page through DeepL itself with the key in `.env`: it comes back into a workspace in German, its
rich text keeps its tags, and it publishes; a wrong key is refused at send with DeepL's reason. `bun test`
does not collect `*.live.ts`, so it runs only when asked: `bun run docker:test:live`. Run it before a
release that touches translation or `@crombolo/deepl`.

### Typesense

`tests/typesense.test.ts` runs the checks in `packages/typesense/test/checks.ts` against a stand-in
(`tests/support/typesense.ts`). `bun run docker:test:typesense` runs the same ones against the real
server in a container: run it before a release that touches the package, as CI does not.

### The walkthroughs

`tests/integration/cli-site.integration.ts` follows every command-line walkthrough as a reader
does, on every push to `main`, so on every release commit too. A tag is refused
until that run has passed.

- "Your first site" runs from an empty folder. Each of the others runs on a fresh
  copy of the site it made, so none can come to need another; one that starts from
  another walkthrough (story 688) runs on a copy of the site that one left.
- Everything in `code` in a "You'll see" line must be printed by that step, or be a
  command the step ran (named by what follows `crombolo`, or by its own name, as `bring-back`). A command that is meant
  to say something is wrong, as `workflows check` does in "Set up approvals", is
  named in the test and must exit so. Code the reader wrote, which nothing prints, is named in the
  test with the file it must be in.
- Sites start as a reader starts them: no settings of the test run's, and the
  password read from what the site prints.
- Otherwise it must be a file or setting the step made. A `bunx crombolo` command
  there is run, and what it prints counts as the step's. A flag the step did not give is
  tried on its last command, or on the one the test names for it.
- A placeholder, as `<the id>`, is filled from what a command before it printed, in the same step or an earlier one.
- A step the reader has nothing to do in is run on a workspace made for it: "Accept what it takes away", as *Spring update* takes nothing away.
- Of those done in the back office (story 737), the stage of code some begin with is run,
  and the site started. Their steps on screen are not: check them against the built back
  office when a screen they name changes.
- A change the step asks for in the back office is made there, over HTTP.
- `test:integration:postgres` follows them again, taking the Postgres choice. The
  step that starts a database in Docker gets one on the run's own server.
- `curl` is answered by the site the test runs, and `crombolo restart` restarts it. The addresses a step gives, as
  `http://localhost:8080`, are replaced by the run's. `bun add` checks that this commit has the package; an extension is
  installed from this commit's packages, served as npm would.
- Google Analytics and Typesense are stand-ins (`tests/support/google-analytics.ts`, `tests/support/typesense.ts`): no
  real key or account is used.
- A walkthrough with a command and no test here fails the suite.
- A step whose command says it leaves out something the step gave it (`"approvals" is left out: …`) fails (story 876).
  `tests/docs-commands.test.ts` finds a section that is gone in any doc's command, without running it.

Not run: `uname`, `bun --version`, `docker info` and `bun install`, which concern the
reader's own machine, and `claude`, which is the reader's own agent. In "Make a page with
Claude" the test does what Claude Code would: it calls `content_new` and `content_publish`
through a real MCP client on `bunx crombolo mcp`. Its `crombolo login` is approved in the back
office over HTTP, signed in with the password the site printed, as it is for "A contact form",
whose form is sent over HTTP too. "An application form" makes its service account and approves the
application over HTTP, and reads the link that sets a password from the site's log. The approvals walkthroughs (story 688) accept Maya's
invitation over HTTP, and sign in as Maya the same way for "Review and approve".

## The browser suite

`bun run test:browser` drives the real vendored backoffice with the installed
Chrome (Playwright, `channel: 'chrome'` by default, headless, no browser download;
`CROMBOLO_BROWSER_CHANNEL=''` selects the bundled Chromium instead, which is what
the container and CI use)
against a throwaway copy of `apps/site`: its schema and views, a fresh SQLite
file, a known admin password (`tests/browser/serve.ts`). It is not part of
`bun test` or `bun run check`; specs are `tests/browser/**/*.browser.ts`. The
site also gets an "Every editor" content type, generated at startup with a
property for every built-in data type, and a view that renders a crop of its
image picker. The suite shares that one site, so every test names what it
creates uniquely. Beside it, `serve.ts` boots a second site at `127.0.0.1` on the next
port, whose members the first holds (story 444, `members-elsewhere.browser.ts`): a
different host, so the two sites' sign-in cookies stay apart. It reaches the first through
a front five ports on, which a journey makes fail and answer again (story 461,
`MEMBERS_SOURCE_SWITCH`). A fourth, at `127.0.0.1` three ports
on, has an extension installed with a root at `/shop` and a `web` node on the same
database one port further (story 459, `extension-root.browser.ts`). The suite has no
npm registry, so `serve.ts` installs it before the session as the CLI does, from a
packed file. Another, ten ports on, installs through a host (story 824, `host-site.ts`), from a
registry stub of its own; a journey posts what that host does next to its switch, one port further.

What a workspace can hold is read only in Main, so a journey that changes any of it is in one (`fixtures.ts`):
`workInWorkspace` makes it through the API and puts the tab in it, `inMain` puts what a test needs in Main, by a
workspace that is published, and `publishWorkspace` publishes one without the screen. Each made that way is discarded
after its test.

In CI a failing test is tried three times, and the run goes on until 25 tests have failed, so one run
shows every fault but a back office that can't start. The trace kept is the first try's.

| Spec                          | What it drives                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content.browser.ts` | in a workspace, the create dialog, and a page made, saved, published with its workspace and rendered; rich text kept across a reload; the Info tab; and the create dialog under a page offering that type's allowed children rather than the root set |
| `settings.browser.ts`         | a template added to a content type stays after save; a new template starts as a TSX view, a master template becomes its layout export, saves as TSX and reopens with its master; a new partial view starts from the TSX skeleton, and a stylesheet and a script save and are served; the log viewer's overview and search show the server's own events |
| `document-actions.browser.ts` | every action in a page's menu through its dialog: notifications and hostnames in Main; blueprint, duplicate, move, sort, unpublish, public access and trash in a workspace; restore, delete and empty in Main's bin; save and preview |
| `media.browser.ts`            | every property editor renders and an upload saves; an image dropped in Media, picked on a page and in its rich text, published, and its crop served                                                                                                                                                                                                     |
| `blocks/untouched.browser.ts` | a page with every kind of block opened and left for another: nothing is asked and no version written; after a real edit it asks |
| `edit-in-workspace.browser.ts` | story 1114: a live page is read only in Main and changed in a new workspace named after it, Main as it was; a delete from Main's tree asks where first |
| `main-read-only.browser.ts` | story 1114: each kind of thing a workspace holds opened in Main, with nothing to type in; copying, moving, sorting and making in Main's tree each ask where first |
| `workspace-publish-beside.browser.ts` | story 1115: a page saved in a workspace says so once, and *Publish…* there, *Publish* on a media screen and *Schedule…* on a type's lead to *Scheduling* |
| `workspace-published-whole.browser.ts` | story 793: a page taken down and brought back from its bar in a workspace, then the workspace published: what *Scheduling* says it does, and what the summary says |
| `umbraco-19.browser.ts` | story 277: Search indexes lists, searches and shows what is stored; a group's blueprint folder and shared fields set on its screen; blueprints in the Library, their old address forwarding |
| `users.browser.ts`            | a user created in the Users section and put in a group restricted to one branch; the group opened and saved; signed in, that editor sees only the way to their branch and is offered Create but never Delete. A dictionary item opened from the Translation tree and its translation saved                                                              |
| `approval-pages.browser.ts`   | the pages a command-line sign-in, an agent and a push are approved on: every control reached at every size, no circles in High contrast or forced colours, and a refused code's field marked |
| `login.browser.ts`            | an invitation link followed on our login page, a password chosen, and a sign-in; then "Forgotten password?", the reset link, a new password and a sign-in                                                                                                                                                                                               |
| `library.browser.ts` | the Library section: Create offering the site's element types and not just Folder, then an element Main asks a workspace for, named, filled, published, and appearing in the tree; and the workspace hint that an element type is not in the Library until that flag is on, silent for one that is and for an ordinary content type |
| `variants.browser.ts` | a page that varies by culture made in English in a workspace, then given Danish and published; each rendered under its path-prefix hostname, Danish falling back to English |
| `block-alias.browser.ts`      | a page's blocks opened in the block editor: an alias shown, one another block in the list has refused, and a page save keeps both (story 253)                                                                                                                                                                                                           |
| `blocks/block-list.browser.ts` | story 456, against the block site `blocks/site.ts` writes: a block added from the catalogue, filled inline and in its workspace, saved, published and rendered; reordered by dragging with the mouse (Umbraco's sorter follows pointer moves), deleted, a delete taken back at its confirmation; its settings set; the editor's own mandatory and minimum messages, and the server's refusal of a draft saved before the rules (`blocks/seed.ts`, below a page of its own so Content does not open on it) marking that block alone; a block copied and pasted into another property |
| `blocks/block-grid.browser.ts` | story 456: a block placed in an area that offers only what its allowance allows and no second once full; a block's column span resized by dragging its handle; saved, published and rendered with its areas |
| `blocks/single-block.browser.ts` | story 456: a Single Block's one block added, filled, saved, published and rendered, no second offered |
| `blocks/rich-text-blocks.browser.ts` | story 456: a block inserted in rich text from the toolbar, deleted and brought back by the editor's undo, saved, published and rendered |
| `blocks/variant-blocks.browser.ts` | story 456: a block that varies by culture edited in English and Danish, published in each, each rendered with its own text under its path-prefix hostname |
| `keyboard.browser.ts` | story 275: a workflow stage moved with the arrow keys and connected with Enter, each announced and keeping the focus; a save announced, and a dialog taking the focus and giving it back |
| `intercepted.browser.ts` | story 728: Actions lists each action with what uses it, what it has intercepted and its rule; a module's panel the same, an operation linked to its file; the tree's mark |
| `extension-root.browser.ts` | story 459: an extension's root listed in Installed and under Home with its owner line; its Title changed in a workspace and published; a write to its public route read back from the `web` node; removed in Installed, the dialog naming its root and the page under it, and the root restored from the recycle bin |
| `host-installs.browser.ts` | story 824: an install through the host followed in its card and after a reload, given up on once the host is silent, a failure's reason shown as text, then installed; at 390 px nothing goes sideways; a removal that fails, turned on again, and one that is done |

### In the pipeline

The suite is a CI job of its own, and one of two things that do not run every time:
it takes ~7 minutes at one worker and is the most runner-sensitive thing here. On
`main` it runs when the commit message contains `--browser-tests` or `--release`. A
tag publishes only a commit whose CI run passed with it (`release:verify-ci`), so
nothing is published without it, unless the commit says `--skip-browser-tests` beside
`--release`, for a release the maintainer has chosen to publish without it. Pull requests
never run it.

The same switch turns on story 626's analytics checks in the front-end smoke runs, which
otherwise run on every push without them: the `next` and `spa` jobs set
`CROMBOLO_ANALYTICS_BROWSER_CHECKS=1`, the smoke scripts' `--analytics`, and the `next` job
installs Chromium for the Harbourstone only then.

The Postgres leg of the unit suite is the other. Each server boot and each query
is a network round trip, which makes it about twice as slow as SQLite, so a
pull request runs the suite on SQLite alone.

Its one job took 17 to 28 minutes and set the length of every release, so it
runs as four shards, `test (postgres 1/4)` to `4/4`, each a run of its own with
its own database. `scripts/test-shard.ts` splits the files by their measured
Postgres time in `tests/shard-weights.json`, heaviest first onto the lightest
shard. A file with no time counts as the median, so a new file needs nothing.
To refresh the times, run `bun run ci:weights <run-id>` on a CI run. SQLite runs as
four shards too. Every push to `main` runs the
Postgres leg too (story 085), and `integration-postgres` runs the integration files
where the database matters on Postgres. Locally, `docker:test:all` is
the release's matrix.

A release commit also runs the two `beside` jobs (story 601), about a minute each once set
up: the candidate upgrades the database under an older release that is still running. See
`docs/packaging-and-upgrades.md`, "Tried beside the release before".

The load tests run in CI on a release commit only: the `load` jobs start when the
last commit's message says `--release`, beside the rest of CI, and release.yml's
`verified` job refuses a tag whose commit's run did not pass with them, so the tag
publishes in minutes rather than waiting for them. The `load (postgres)` leg is
sharded (story `201`): three jobs run the concurrency test, large-site benchmark and
media-library benchmark in parallel, and the small-site benchmark runs on the last
shard, beside the concurrency test, so it does not wait behind the large site. The selector takes an optional suite:
`bun run scripts/test-shard.ts <shard> <total> load`. It discovers both
`*.load.ts` and `*.bench.ts` under `tests/load/`, using that directory's
`shard-weights.json`; the unit selector's existing invocation and weights stay
separate. Unknown files get the suite's median time, as in the unit split.
Every job has its own Postgres service and per-process database, and a tag
publishes only once every matrix job passed. `load (sqlite)` keeps its existing
sequential `test:load` and `test:bench` steps, and restores the vendored back office first,
which the 512 MB test packs into its image.

**On Windows** (story 334), the `windows host` job checks a Windows developer's host
in a few minutes on every push: the checkout's line endings, the frozen install,
`docker compose config` with a Windows path, and the pre-push hook's Windows path (it
runs the gate in the SQLite test container, which the job checks with
`CROMBOLO_HOOK_DRY_RUN`), and `bun run check` natively, which passes on Windows. Windows runners cannot run Linux containers,
so the containers themselves are not tried there. The `extensions` job runs the
extension tests on Windows too, and `macos.yml` runs them on macOS, apart from CI: a
release does not wait for it.

The large fixtures stay whole: 25,000 pages in three cultures, a million media
items, 10,000 uploads and 1,500 concurrent-edit operations. Sharding removes
the wait between workloads; the slowest fixture still sets the lower bound.
To run one Postgres shard locally, with small benchmark fixtures:

```sh
docker compose run --rm \
  -e CROMBOLO_BENCH_PAGES=120 -e CROMBOLO_BENCH_MEDIA=10 \
  -e CROMBOLO_BENCH_WIDE=20 -e CROMBOLO_BENCH_SAMPLES=5 \
  -e CROMBOLO_BENCH_LIBRARY=3000 -e CROMBOLO_BENCH_UPLOADS=20 \
  -e CROMBOLO_LOAD_OPS=1500 \
  cms-test sh -c 'files=$(bun run scripts/test-shard.ts 1 3 load); test -n "$files" && bun run test:ci --timeout 600000 $files'
```

Change `1` to `2` or `3` for the other shards. Omitting the benchmark size
overrides runs the release-sized fixtures; the CI jobs set none of them.

In the pipeline, Postgres runs with `fsync`, `synchronous_commit` and
`full_page_writes` off: its data is thrown away with the runner, so there is no
durability to pay for. A step sets them with `ALTER SYSTEM` and a reload,
because a service container takes no command line. It does this for the unit
suite's Postgres leg and for each of the release's load and benchmark shards.
The local `db` container keeps the defaults, since it also holds development data.

Three settings exist for CI specifically. `retries: 2` applies only when `CI` is set,
so a flake on a laptop stays a flake worth chasing rather than being retried away.
`forbidOnly` stops a stray `test.only` turning a green build into one test. And the
HTML report and traces upload as artefacts on failure — a CI-only failure cannot be
diagnosed without them, since the run and its screenshots are gone.

The job installs Chromium onto the runner rather than running inside Playwright's
image, because every other piece of it is one the existing jobs already prove works.
Chromium rather than Chrome also means a CI failure reproduces anywhere with
`bun run docker:test:browser`, Apple silicon included, where Chrome has no Linux
build to install at all.

The browser site also has the extension of `tests/support/forms-extension.ts`, whose fields
`extension-field.browser.ts` picks in the type designer, a "Variant page" type that varies by culture, allows
password resets, and records the invitation and reset links it would have
e-mailed in `output/browser-links.jsonl`, which `login.browser.ts` follows.

Cancelling a dialog makes the client log `Error executing action: {type:
close}` (or `undefined`); the specs that cancel allow those by name.

Two rules keep the suite deterministic. **A test leaves no site-wide state
another depends on**: names and hostnames are unique per run, and a blueprint a
test creates it deletes, so every test passes rerun against the same site
(`--repeat-each`). **Nothing is driven before the backoffice has settled**:
`signIn` and `goToSection` wait for the section to finish rendering, because
Umbraco's client throws from its own code ("Tree context is not set",
"context.provideAt is not a function") when a section is left mid-render, and
clicking the open section's tab navigates again, closing any dialog a test
opens next. Both were found by running the suite repeated under CPU load, which
is how a change to it should be checked.

Every test records what the browser saw (`tests/browser/fixtures.ts`) and
fails on any of it: a console error, an uncaught exception, a request that
failed, or a Management API response of 4xx/5xx. Those are the failures that
leave the backoffice on a spinner with nothing in the server log — the
reason the suite exists, and what catches a regression when the vendored
backoffice is upgraded. The client's speculative token refresh on first load
is allowed by name (Umbraco answers the same 400). A request Chrome reports as
aborted is ignored when the server answered it below 400: the client never
reads an empty (`Content-Length: 0`) body, such as validate's 200 or create's
201, and the login page navigates away on its 200; both look aborted, and are
the same against Umbraco.

Failures keep a trace (`bunx playwright show-trace <trace.zip>`: every step
with DOM snapshots, network and console) and a screenshot under
`output/browser-results/`; the HTML report is `output/browser-report/`. Video is
off — it needs Playwright's ffmpeg download, and the trace carries a
screencast.

The first run found five defects in minutes, none visible to `bun test`: the
Lato fonts the UI library's themes load were never vendored; `data-type/batch`
returned a bare array where the contract says `{ total, items }`, and
`item/data-type` lacked `editorAlias` — together the document editor's
endless spinner; tree ancestors answered 400 for a missing id where Umbraco
answers `[]`; and the live-update WebSocket (`/umbraco/serverEventHub`) did not
exist.

The next session found three more. The seeded rich text data type named
`Umb.PropertyEditorUi.RichText`, a UI the client does not register — Umbraco
seeds `Umb.PropertyEditorUi.Tiptap` with its configuration — so every rich
text property showed "The configured property editor UI could not be
found"; migration 009 corrects existing databases. With that fixed, Tiptap
crashed on load: vendoring built each bare dependency separately, so every
`@tiptap/extension-*` carried its own copy of `@tiptap/core` and ProseMirror,
which refuses to mix copies; they are now bundled in one split build.
`expectEveryPropertyEditorRenders` waits for every property's editor and
rejects the missing-UI placeholder, which never reaches the console.

Save and publish then showed Umbraco's re-login dialog, which threw
`_subject is undefined` on sign-in — an upstream 18.2 race in which both the
dialog and the login view close it. The dialog was the real symptom: every
start reset the admin password and ended all sessions, even when the password
was unchanged, so a watch-mode restart signed open tabs out. An unchanged
password now keeps sessions, and `start:local:watch` passes `--keep-admin`.
The second test saves and publishes a page and checks it renders at its URL.

The create dialog under a page listed only the root types: `item/document`
answered an empty content type id, so the client asked for types allowed at
root instead of the parent type's allowed children. Items now carry the type
and each variant's real state.

Rich text vanished on its second save. Values were stored as JSON text but
returned as that text; the editor copies its value with an object spread, which
turns a string into one key per character, and saved that. Structured editors
now get parsed values, and stored spread strings are repaired as they are read.
The second test types into the rich text editor, checks the published page, and
reloads to check the editor shows what was saved.

The page's Info tab asked for five operations that did not exist: the audit
log, references, redirects, redirect status, and user names for the history.
The audit log now comes from the page's versions, which record who made them.
References and redirects answer empty until relations and redirect tracking
exist. The second test now opens the Info tab.

A template added to a content type vanished on save. The client caches
entity details while connected to the event hub and clears an entry only when
a server event names it, and the hub never sent any. Every change now
announces itself. `settings.browser.ts` adds a template, saves, and checks it
is still shown; it fails with the events turned off.

`tests/vendor.test.ts` pins both for upgrades, without a browser: every
built-in data type names a UI the vendored client registers, the theme
fonts are present, and ProseMirror is vendored exactly once.

## The accessibility sweep

`tests/browser/accessibility.sweep.ts` opens each of Crombolo's own screens and runs axe
(`@axe-core/playwright`) against WCAG 2.2 AA, in Light, Dark and High contrast (story 275). The
screens, and how each is reached, are listed in `tests/browser/accessibility-screens.ts`. A serious
or critical finding fails it, as does a screen that does not open. A finding inside Umbraco's or
UUI's own components is let through only if it is in the sweep's `KNOWN` list, which
`docs/backoffice-hosting.md` ("Accessibility") also lists, with why.

Beside it, `tests/browser/keyboard.sweep.ts` goes through the same screens with Tab alone. It lists
every control a screen shows, presses Tab round the whole page, and fails on a control that is never
reached or that looks no different while it has the focus. It compares the control's outline, shadow,
border and colours, and those of the few elements around it, before and while it is focused. It names
each control by its host, tag and words in `output/keyboard.json`.

Both sweeps open every shadow root as it is made (`openShadowRoots`), so they reach the few Umbraco
closes, as a screen reader does.

Both are on demand and kept out of the browser suite. Their files are `*.sweep.ts`, not
`*.browser.ts`, with a config of their own, `tests/browser/accessibility.config.ts`. They make a
member, a member group, a photo and a workflow in the shared site, and give the administrators a
section for a moment, which other tests there could trip over. Together they take about nine minutes.

    bun run docker:test:accessibility                            # both, every theme
    bun run docker:test:accessibility --grep Dark                # axe in one theme: Light, Dark or "High contrast"
    bun run docker:test:accessibility tests/browser/keyboard.sweep.ts   # the keyboard pass alone

Run it once per major release: for 1.0, and next when 2.0 is prepared. It is not run before each
ordinary release. Each run writes `output/accessibility-<theme>.json`, with every finding of every
impact and the screens that did not open. A screenshot of each screen that did not open goes to
`output/accessibility-unreached/`.

The sweep's list cannot fall behind: `tests/accessibility-screens.test.ts`, in the ordinary unit
suite and with no browser, reads every screen the plugin registers and fails on one the list does
not cover. A new screen therefore gets a line in `SCREENS` with the commit that adds it.

## Manual checklists

Browser tests run only when asked; each backoffice story instead ends
with a checklist to walk in the real backoffice (`bun run start:local`).

While walking one, watch the server console: in development every operation
the backoffice asks for that still answers 501 is logged once, with its id,
method and path, and a running count.

**Story `020` — document workspace**

1. Content → create a Home Page under the root; leave Title empty; *Save and
   publish* → the Title field is marked "A title, please" and nothing appears
   in the tree.
2. Fill Title, *Save and publish* → a success toast, the page in the tree,
   rendered at `/`.
3. Reload the browser deep-linked to the page's edit URL → the workspace opens
   and the tree is expanded to it.
4. Edit Title, *Save* → Info tab shows "Published, pending changes"; the site
   still renders the old title; *Save and publish* → the new one.
5. The Recycle Bin node opens without an error toast; trash the page → it is
   listed there.

**Story `021` — Settings section**

1. Settings opens with no error toast; every tree expands (Partial components,
   Scripts, Stylesheets, Dictionary, Media Types, Member Types are empty).
2. Content Types → create a folder "Pages"; inside it a type with a tab,
   three properties on three editors — one via *Select editor → create a new
   data type* — a composition, an allowed child, and *Create template* on.
   Save → `components/content-types/Pages/<alias>.type.ts` is written with the component
   beside it, and the data type's file is in `components/data-types/`.
3. Reload → the tree shows the folder and the type; the Compositions tab lists
   the other types with their folder paths; the Templates tab shows the new
   template as default.
4. Rename the folder → the type's files follow; move the type to the root →
   they move to `components/content-types/`; delete the folder.
5. Languages → add Danish with English as fallback → `schema/languages.ts`
   lists both; delete English → refused (Danish falls back to it).

**Story `025` — variants and localisation**

1. Settings → Languages: add Danish, falling back to English. Settings → a
   content type: *Allow vary by culture*, and on its Title property too.
2. Content → create a page of that type in English, *Save and publish* → the
   dialog offers English only (Danish is not created); publish.
3. Switch the workspace to Danish, name it, leave Title empty, *Save and
   publish* → choose Danish only.
4. *Culture and Hostnames* → `localhost:8080/en` English, `localhost:8080/da`
   Danish → `/en/` shows the English page, `/da/` the Danish name with the
   English title (a view using `fallback: 'language'`).
5. Edit the English title, publish Danish only → `/en/` still shows the old
   title; the English variant reads "Published (pending changes)".
6. Translation → create a dictionary item with both translations; export it,
   delete it, import the file → it is back.

**Story `026` — users and groups**

1. Users → create a user in Editors → the dialog shows a first password; the
   user signs in with it in another browser.
2. User Groups → create a group with Content only, a start node on one branch
   and no Delete; put the user in it → signed in again, they see only the way
   to the branch, no Delete in its menu, and the Recycle Bin is empty.
3. Their profile → change the UI language to Danish → the backoffice follows.
4. As the administrator, disable the user → their open session ends; enable
   and unlock them.
5. With `sendUserLink` unset in production the Invite button is hidden; in
   development *Invite* prints the link to the console, which opens our login
   page to choose a password.

**Module graph** — two layers, because resolution and linking fail differently.

`tests/boot.test.ts` walks every module reachable from the backoffice entry point
through the served import map and asserts nothing 404s: 6,556 modules in under a
second, in-process (`createServer()` returns the fetch handler, so no port is
bound).

`check:modules` then verifies the graph the way a browser links it — every named
import really exported, `export * from` chains followed, every module valid ESM.
A module can resolve, serve a 200, and still refuse to link; that is exactly what
happened with `deps/uuid/index.js`, and only this layer caught it.

Neither is a substitute for a browser: they prove resolution, content types and
linkability, not the absence of runtime errors.

Browser/UI tests are out of scope unless explicitly asked for; the backoffice is
upstream's code and upstream tests it (423 `*.test.ts` under web-test-runner, plus
Playwright e2e against MSW mocks).

## Story `001` coverage

Story `001` ships behaviour, so it ships tests. Specifically:

- **contract loading** — the vendored `OpenApi.json` parses; path, operation and
  schema counts match the recorded expectation (428 / 513 / 507), so an
  accidental re-vendor from a different version fails loudly
- **route table** — every operation in the spec resolves to a handler or an
  explicit `501` stub; no operation is unroutable; no duplicate operation ids
- **router** — path matching including `{id}` params and the `v1.1` route;
  unknown paths 404 as Problem Details
- **cross-cutting middleware** — `Umb-Notifications` present on non-GET and absent
  on GET; Problem Details shape with `type: "Error"` and `operationStatus`;
  `skip`/`take` validation returning 400 when skip is not a multiple of take;
  camelCase and string-enum serialization
- **dialect seam** — the same migration runs on SQLite and Postgres; the schema
  self-check passes on both; the lock abstraction serialises two concurrent
  writers
- **packaging** — every published manifest carries the metadata npm needs and an
  `exports` map whose targets exist on disk; one version across the set, the
  vendored client excepted; and `bun.lock` agrees with the manifests, because
  `bun pm pack` resolves `workspace:*` from the lockfile and not from the
  manifest — a mismatch publishes packages pinned to a version nobody released
- **vendoring** — `packages/backoffice-dist/dist/` has the expected entry points, the
  generated import map resolves `@umbraco-cms/backoffice/*` to files that exist,
  and no bundled `external/*` file contains an unresolved bare import

That last one is the test that would have caught the unrunnable npm client (story `001`) before it cost a day.

## Working directories

Each test builds a throwaway site with `mkdtemp` under `output/`, and `mkdtemp` does
not create parent directories. `tests/support/db.ts` creates `output/` at module
scope: every test that needs a site directory reaches that module, directly or
through `harness.ts`, and an import is evaluated before the importer's body, so
there is no test that can need the directory without passing through the code
that makes it. The browser suite's server does the same for itself in
`tests/browser/serve.ts`.

Without that, the suite passes on a machine that has run it before and fails ~50
tests with `ENOENT` on a fresh checkout — which is exactly what a CI runner is. It
is deliberately not a `bunfig.toml` preload: a root config file is one `git add`
away from being left out of a commit, and then the suite fails only on CI.

`bun test` also **scans `output/`**, so a `*.test.ts` left there by hand is
collected and run alongside the suite. The generated site directories hold no test
files, so this never bites the suite itself, but a throwaway reproduction written
into `output/` will keep failing every run until it is deleted. Worth knowing
before spending time on a failure that belongs to nothing.

**An interrupted Postgres run used to poison the database.** `resetPostgresSchema`
drops `public` and recreates it; a run killed between the two leaves the database
with *no schemas at all*. `connect()` issues `CREATE EXTENSION IF NOT EXISTS citext`
on every Postgres connection, and that needs a schema on the search_path to put the
extension in — so every later run failed at *connect*, before reaching the code that
would have recreated the schema, with 240-odd "no schema has been selected to create
in" errors and no way out but `psql`. `tests/support/db.ts` now ensures `public` on a
connection of its own before calling `connect()`, so a Ctrl-C is survivable. Worth
knowing that the same shape exists in the product: a Postgres database whose
`public` schema has been dropped cannot boot crombolo, and says so obscurely.

The suite also wants `packages/backoffice-dist/dist/` present. About twenty tests
skip themselves without it and the cache-busting hash test fails outright, so CI
builds the client in its own job and the test jobs restore it from the cache
rather than running against a missing one.

## Status

**554 tests, green on both SQLite and Postgres** (a few are dialect-specific and skip on the other), plus 22 browser tests.

Defects the suite found while being written — the case for running both dialects
from the start rather than porting later:

- Postgres `SET search_path` does not survive Bun's connection pool, so tables
  leaked into `public` and state bled between tests. Fixed by resetting the
  `public` schema per test. Since story `044`'s round of fixes, each run also has
  a database of its own, so runs can overlap.
- Postgres refuses to infer a type for a parameter used only in `? IS NULL`, so
  that query is now built conditionally instead.
- The lock test asserted one exact ordering of two concurrent writers, so it
  failed on Postgres whenever the second writer won the advisory lock — a real
  race between the acquirers, not a failure to serialise. It now accepts either
  order and still rejects interleaving. An assertion that over-specifies is the
  same defect as one that under-specifies: both report the wrong thing.
- **Postgres normalises `uuid` values to lowercase on read while SQLite stores
  text verbatim**, so the uppercase object-type constants never matched on
  Postgres. Everything now goes through `normaliseUuid`.
- The import map advertised monaco after monaco failed to bundle — a dangling
  entry that fails at runtime with an opaque module-resolution error.
- The module-graph crawl found 27 bare specifiers with no import-map entry plus a
  missing `package.json`, none of which a unit test would have noticed.
- A relative views directory broke dynamic `import()` of templates, because a
  relative specifier resolves against the importing module, not the working
  directory.
- **Bun tree-shook `uuid`'s re-export barrel** down to an export clause whose
  bindings did not exist, so the browser refused to link it and the whole
  backoffice failed with `Export 'A' is not defined in module`. The module
  resolved and served a 200, so the resolution crawl saw nothing wrong — this is
  why `check:modules` validates bindings, not just resolution.
- `packages/sysinfo` imported a JSON module without an import attribute, by a
  relative path that escaped the served root.
- **Servers left running between test files.** `boot.test.ts` never closed its
  server, and `auth.test.ts` closed only the database, not the server. Their
  cache pollers kept registering a stale node in whichever schema the shared
  Postgres database held next, which now and then made another file's production
  boot see a node that was not there. Every test now closes the whole server
  (`server.close()`: jobs, poller, watcher, then the database).

## Operations one after another

Every pair of operations on pages, media, the Library and types is tried in Main, in a workspace then published, and across the two (story `938`,
`tests/operation-pairs-*.test.ts`), and held to the rules in `tests/support/operation-rules.ts`.

**A pair that waits for a story** is in `tests/support/operation-pairs-waiting.ts`, under the story's number with the fault it must show. One that no longer
shows it fails, so the fix takes it off:

1. Fix the fault, then run the story's own pairs. The name is what the list has, as a regular expression:

   ```sh
   docker compose run --rm -e CROMBOLO_PAIRS_ONLY='pages in a workspace: (move|bin), then' cms-test-sqlite \
     bun run test tests/operation-pairs-pages-workspace.test.ts --timeout 20000
   ```

2. Each that is right now says "it no longer fails as story … says": take its line off the list, and the whole entry once it has none.
3. Any other fault it shows was hidden by the first, and is printed with the steps that led to it.
4. Run `tests/operation-pairs.test.ts` and the files of the kinds the fix touches whole, as it may have put right pairs of another story, or broken one.

`-e CROMBOLO_PAIRS=say` prints every pair with its steps and what broke.

**Carried to a second site.** `tests/operation-pairs-carried.test.ts` does every two operations on one item in one workspace of a site, takes the published change to a copy of that site, and compares the two (stories `1043` and `1045`). It does the same for an
operation on what another workspace put in the bin. A new operation joins it by being in the pairs. `tests/support/operation-carried.ts` says what may differ and why.
The sequences below carry every change they make (story `1049`).

**Public files, and the site's code that isn't text** (stories `1221`, `1259`). `tests/operation-pairs-public.test.ts` does every two of adding, replacing and removing one file of each, in one workspace, in one after another and in two open side by side,
publishes each and undoes it. One seed in five of the sequences below, but for those requested first and those that are only changes, has each workspace add, replace and remove one as it goes live (`filesIn`,
`tests/support/operation-files.ts`), and holds both sites' folders to it after each publish and undo. It is kept with `files: true`, and isn't done on the `mixed` site.

**In one step.** `tests/operation-one-step.test.ts` does each operation as a change with no workspace (story `1148`), publishes it as it is, or once it is made a workspace and changed again, has the second site take it, and undoes it.
One seed in four of the sequences below publishes each of its workspaces as such a change (`onceOf`), and is kept with `once: true`.

**Requested first.** `tests/operation-asked.test.ts` does each two of requesting a publish, withdrawing it, sending it back, publishing and deleting, on a workspace that is open and on one that is requested (story `1138`).
One seed in three of the sequences below has each of its workspaces requested, withdrawn, sent back and requested again before it goes live (`askedOf`), and is kept with `asked: true`.

**The days of the recycle bin.** One seed in five of the sequences has them pass, halfway and at the end (`withDays`, story `1152`): what is in the bin goes, but for what an open workspace has edited (story `1329`), nothing else changes, and the second site's own days pass after it took the change. `tests/operation-days.test.ts` has the same step, `Main: the days pass`, among chosen ones.

**Sequences.** `bun run docker:test:sequences` does five to ten operations one after another, chosen by a seed, across Main and two workspaces, and holds each
step, each publish and what is left to the same rules. It goes from seed to seed for ten minutes. Three seeds in four are on pages, media or the Library. The
fourth is on a `mixed` site (`tests/support/operation-mixed.ts`): two languages, items that use one another, words, times and types,
and an import with files that is undone, with a file saved in between (story `1082`),
judged by the second site alone. What fails is cut down to the fewest steps that still fail so, and printed with its seed:

```
FOUND seed 604, 3 of 5 steps:
  one workspace, make Spare: done
  …
  steps: [
    'one workspace: make Spare',
```

- **One seed again:** `docker compose run --rm cms-test-sqlite bun run test:sequences --seed 604`. The same seed does the same steps, until an operation is added
  or `sequenceOf` changes. On Postgres, use `cms-test`. The second site is made again with it, on the same database: which one follows from the seed too.
- **Keep what it finds:** add the printed steps, under a name that says what goes wrong, to `tests/support/operation-sequences-kept.ts`. It then runs with the suite,
  on both databases. Fix the fault; or, where that is for later, add it to `operation-pairs-waiting.ts` under its story, as a pair is.
- **A second site takes each change** (story `1049`, `tests/support/second-site.ts`), by the requests a person's site makes: the change is fetched, staged, and published
  there. The two are then compared whole (`whole-site.ts`): items, places, order, languages, what is live, drafts, rules, times, types, words, files and the bin.
  What Main records in no change, such as media moved by hand, is done by hand on both.
  - It isn't a perfect copy. Its items, types and languages have other ids and are read in another order, and it has things of its own in its bin.
    On Postgres, one seed in three goes from Postgres to SQLite and one from SQLite to Postgres (`betweenOf`).
  - One seed in five sends its workspaces while they are open, before the first site publishes them (`aheadOf`).
  - **What may differ** is `MAY_DIFFER`, and what may be refused is `MAY_REFUSE`, each rule with the story that decided it. A fault never goes there.
    `tests/second-site.test.ts` shows each failing on a fault put there on purpose. A difference that nothing allows and no answer names is a fault, `carried: …`.
  - **What it found and waits for a story** is in `operation-second-waiting.ts`, with the sequences that show it. One kept with `carried: true` has its second site too;
    `ahead` and `between` are printed with the steps where the seed had them, and are kept with them.
  - `-e CROMBOLO_SEQUENCES_ALONE=true` goes without the second site, to tell a fault of one site from one of the two. `-e CROMBOLO_SEQUENCES_TREE=mixed` tries one kind.
- **What the rules remember of an undo and a refused publish** (story `1051`): undoing a step on an item leaves what is below it as its own steps left it, and a
  conflict answered at a publish that was then refused isn't expected again while Main has what was chosen over (`1248`).
- **A move into the page it is already in** is no move, in Main as in a workspace (story `627`): the item keeps its place in the order.
- **What is below an item in the bin** (story `1065`): one that a workspace moves again after Main has binned it takes what is below it out with it, and a copy
  made from the bin is for those its page was for where it was.
- **A fault that waits** ends a sequence and isn't reported, so a night isn't spent on what is already known. `after` in the list says after which steps it is
  taken for that one, or all of several. Keep it narrow, and take the whole entry off with the fix.
- **Each night** (story `1033`) `.github/workflows/sequences.yml` runs them for an hour on each database, then the stops for ten minutes, where `main` has changed
  since a night passed. *Run workflow* starts one at any time. They are not in CI and stop no release: a new seed may find an old fault.
  - The seed to begin from is the run's number, so each night tries new ones and a job run again tries the same.
  - A failure opens an issue, “The nightly random operations found a fault”, with the commit and the command for each seed. Later nights run its seeds again first
    and add what else they find. It is closed by the night that finds nothing, those seeds included (`scripts/sequences-issue.ts`).
  - The issue and the log say seeds and never steps (`CROMBOLO_SEQUENCES=seeds`), as the fault may lose content and isn't fixed yet. Don't write them in the issue.
  - **To run a night's seed again,** check out the commit the issue names and run its command: it prints the steps, cut down to the fewest. On a later commit the same
    seed may do other steps, where an operation was added. A stop depends on the machine too, so run it a few times.

**On an ordinary push** CI runs the pairs on SQLite alone: `CROMBOLO_TEST_PAIRS` is false for its Postgres jobs, but for a release.

## The recycle bin's contract

`tests/bin-contract.test.ts` (story `1155`) makes each request of the recycle bin that 0.117.1's back office and command line make, for pages, media,
Library items and Library folders, and holds that what 0.117.1 answered is answered still: the status, and each field with the same kind of value. A new
field is no fault, nor is what a restore answers now where it answered nothing. It holds the webhooks raised, the capabilities, the commands with their flags and output, and the rights in the same way.

`tests/fixtures/bin-contract.json` was written by that release, not by hand: the test was copied into a checkout of `v0.117.1` and run with
`CROMBOLO_RECORD_BIN_CONTRACT=1`. It is not written again from a newer release. `tests/bin-after-upgrade.test.ts` has what 0.117 could leave in the bin and
nothing can since.

## A server stopped at a point

`reached('<point>')` (`packages/core/src/stop-points.ts`, story `960`) names a place where a server stopping matters. On a real site it does nothing. A test gives
`atStopPoints` what to do there, and `tests/support/stopped-at.ts` has the two uses:

- `stoppedAt(point, work, nth)` leaves the work there for good, as a server that died, and the test goes on with another server on the same database.
- `meanwhile(point, then, work)` runs something else there, then lets the work go on.

The points are the `StopPoint` type's. `publish:all-written` is inside the transaction with every file prepared under another name, for a publish and an undo. `publish:to-place` is just after its commit, with none in place and the locks still held, and `publish:file-renamed` comes after each file is; stop there only in a process of its own. `publish:committed` is after the locks, with all of them in place.
`revert:committed` is an import's undo with its content back and nothing else, and `revert:step` comes after each step that follows, before and after it is noted.

A stop inside a transaction needs a process of its own (`tests/support/stops-publishing.ts`), as one left open here would hold its locks. A new point goes in the
`StopPoint` type with what is true there.

**Every work that writes in more than one place** (story `952`) is stopped so, in a process killed at the point, and started again:

- `tests/server-stopped-halfway.test.ts` does it to a page's publish and move, a workspace's publish and its undo, an upload, media deleted, each background job on
  media, an import and a replace; each with the server alone and beside a second one that runs throughout. `stoppable` (`tests/support/stops.ts`) gives a site,
  `killed({ point, requests | job | install })` and `started(look)`, which starts it again, looks for damage and asks both servers the same.
- `tests/server-stopped-halfway.test.ts` also does it to what the journal notes (story 1097): a member type made, a page type moved to a folder, a language, the address setting, a type's search fields, and what follows a publish.
  And to a publish's files, its undo's and a release's (story 1098). The journal itself, with its cases, is `tests/journal.test.ts`, and the files under other names `tests/prepared-files.test.ts`.
- `tests/definitions-waiting.test.ts` reads the site's files between such a stop and its end: by a sync, a command and a start (story 1097). It also has another process change them while a sync, a save or an upgrade is at work.
- `tests/definitions-edit-whole.test.ts` has an edit of member types and workflows refused or stopped inside its save, and compares every definition file and the rows before and after. It also has it wait for whoever holds the pages and wants the members (story 1097).
  Its first test sees the page missed for a moment on the server beside, which is story 1268, and fails once it no longer is.
- `tests/definitions-stopped-halfway.test.ts` does it to everything else that saves files of Main (story 1097): a workflow, a definition's own code, a type made another kind, an import in Settings, a component, a middleware moved, an extension's types swept, and a site given its files.
- `tests/public-files-published.test.ts` does it to a publish of public files and its undo (story 1221), and to one whose bytes got ready are gone.
- `tests/commands-partly-restored.test.ts` (story 1230) kills a restore at each step, and holds that no command but the five that help reads or changes the site: every row and file is compared.
- `tests/restore-cut-short.test.ts` does it to `crombolo backup` and `restore`, alone and with another server running (`tests/support/server-beside.ts`),
  `tests/upgrade-killed.test.ts` to an upgrade's steps, with a server starting beside it on Postgres, and
  `tests/revert-cut-short.test.ts` to an import's undo.

- `tests/staging-stopped.test.ts` does it to a staging into a new workspace and an undo made in one, at `staging:part-written`, and `tests/change-jobs-stopped.test.ts`
  to a publish, an undo and a staging that are waited for as jobs (story 1257).
- A look at a job is answered during a publish on SQLite only where the database is a file (`docs/data-model.md`,
  "Looking on"). In memory, as most tests are, it waits until the publish has ended: a test of what is said meanwhile
  gives its site a `sqliteFile`, as `change-jobs-look` does.

**A job of a server that died** rightly stays *running* for about three minutes: a running job says it is alive every 30 seconds, one silent for two minutes is taken up again,
and a server looks for those at most once a minute. So a test calls `silent()` before `started`, which makes the killed server's jobs that old, then `jobsLeft(h)`, which runs what is due until nothing is left.
One look isn't enough: the server that was started may have just looked itself, and be doing the job.

**With every change as a job.** `CROMBOLO_CHANGES_AS_JOBS=1` has the tests' client ask for each publish, undo and staging as a job and wait for it
(`tests/support/as-jobs.ts`), so any test, and `test:stops`, can be run that way.

**To add a stop:** name the point in `StopPoint` where a stop would leave one place written and another not, call `reached` there, and kill a server at it in the first of
those files. What the site is afterwards is the work done, or not begun.

**Stops nobody named.** `bun run docker:test:stops` kills a server or a `crombolo restore` at moments chosen by a seed, one after another for ten minutes or
`--minutes <n>`, and asks the same of the site. What fails is printed with its seed, the work and the milliseconds into it. `--seed <n>` does the same work and the same
wait again; how far the server has got by then is the machine's, so run it a few times. Then name the point and add it above. It runs each
night for ten minutes on each database, after the sequences.

## A connection waited for

On SQLite a transaction has the one connection from its beginning to its end, and what anybody else asks waits (story 1263,
`docs/architecture.md`, "One queue for SQLite"). Work that a transaction waits for, and that isn't of its own chain, then waits for the transaction: neither
goes on. In a test this fails within two seconds of the transaction's last statement, and the test is told of three places: where what waited was
asked, where the transaction began, and where it last ran a statement (`tests/support/stalled-waits.ts`).

It is one of these:

- **a test that holds a transaction open and awaits a request from outside it,** with `meanwhile` at a point inside a transaction. Nobody else can be
  answered there on SQLite. Start the request and don't await it, do the write in the transaction's own chain, or ask it on Postgres alone;
- **code that begins work in a transaction on another chain,** from a timer, an event or a promise made before it, and awaits it there. Hand it the
  transaction, or run it after the commit (`doAfter`);
- **a transaction that waits for something slow,** such as another service. Ask that before it begins.

`CROMBOLO_TEST_LONG_SECONDS=60 bun run docker:test tests/beside-a-long-transaction.test.ts` holds a transaction for as long as a real one takes.

## When a test may read source

A test runs what it is about. One that looks for lines in this repository's own source fails when a line is reworded and
passes when the behaviour breaks (story `775`). Reading source is right for three things:

- **a rule over the whole codebase,** such as no native dialogs in the back office, or no Umbraco name on screen;
- **what the vendored client has to have,** so that an upgrade of it that moves something fails here;
- **browser code that guards against an attack,** where the guard has to be there whatever a page does.

For anything else, in this order: call the function, moving it into a module of its own if it is out of reach; start
it in a process of its own and see what it does, as `shutting-down.test.ts` does with a signal; or open it in the browser
suite. Break the behaviour by hand once and see the test fail before keeping it. Colours, words and layout are
looked at, not tested, unless something depends on them.

**Signals.** `shutting-down.test.ts` runs `crombolo start` as a child process, where a signal nothing handles ends it. As
PID 1 of a container such a signal is dropped instead, and nothing here runs a site that way: the test shows the
handlers are there and what they do, not `docker stop` itself.

## The consumer test

The suite runs inside the workspace, where the root depends on every package, so
it cannot see what breaks for a site that depends only on `@crombolo/crombolo`. story `010`'s exit
test is therefore a directory outside the repo: `bun link crombolo`, `crombolo
init`, a view, boot, sign in, create a type and a page through the API, render.
It found a JSX import-source name that resolved everywhere except from a real
site. Until it is automated, it is the manual gate for any change to package
boundaries, `exports`, or dependencies.

## Testing a site's own actions

A site tests its server actions with `intercept` from `@crombolo/crombolo/testing` (story 728),
under `bun test` in the site's folder: the example, what it answers and what it does not cover are in
[`actions.md`](actions.md#trying-an-action). `tests/intercept.test.ts` runs such a test in a site of
its own, and `tests/docs-actions.test.ts` the guide's.

## The signed-in harness

`tests/support/harness.ts` boots the real application and completes the whole
OAuth flow — login, authorize, code exchange — then carries cookies, so a test
calls the Management API exactly as the backoffice does. Nothing is stubbed: the
The story `004` and `005` suites exercise the same code path a browser would.

Because the harness boots a server per test, each one must close through
`h.db.close()` (`afterEach`), which drains its jobs and dispatcher as well as
closing its database, or Postgres runs out of client slots. Sequential source
and target fixtures reuse the run's Postgres database, so the source must close
before the target boots and resets it. The import fixture does this before
starting each site (story `200`), as does the server-bundle routes fixture;
otherwise pending source notifications can deadlock with the target's
`TRUNCATE`.

A site's stylesheets, scripts and public files default to its own `css/`, `scripts/` and
`public/` when a test gives a `siteDir` and not them (`siteFolders`, story `689`). Their
config defaults resolve against the working directory, which in the suite is the checkout,
so a whole-site replace in a test that left them out swapped the repository's own `scripts/`
out from under every other test.

### Two suites at once

The harness gives each test **process** its own views cache
(`.crombolo/views-<pid>`), which is what makes it safe to run a second suite —
or a single file beside a full run — without the two interfering.

Without it they do, in a way that looks nothing like its cause. The views cache
is content-addressed, so two processes over the same views compute the same
generation hash and therefore the same `.partial-<hash>` staging directory; one
renames it while the other is still writing into it
(`render/src/snapshots.ts`), and every render in the losing process fails with
`ENOENT`. The symptom is a scatter of unrelated-looking failures — redirects,
hostnames, preview, media, value converters — all of which happen to render a
page.

The path stays **relative**, so it resolves against whichever `siteDir` a test
configured. That matters as much as the pid: a fixture site with its own
`siteDir` keeps its own cache, and two fixtures whose views happen to be
identical do not share a generation that evicting would pull out from under
either of them.

## What a test needs in Main

Story 1126: a test's pages, media, Library items, types and dictionary reach Main the way a
site's do, made in a workspace that is published. `tests/support/in-main.ts` does it:

```ts
const home = await inMain(h, async (main) => {
  const made = await main.post(`${V1}/document`, { … })
  expect(made.status).toBe(201)
  return made.headers.get('umb-generated-resource') as string
})
```

`inMain` opens one workspace, gives `main`, a client like `h` whose every request is made in it,
and publishes once when the function returns. Put a whole set-up in one: each publish costs about
50 ms on SQLite. One run inside another works in the outer one's workspace. A refused publish
throws, with what the site said. Its options:

- `accept` goes ahead with what the publish takes away, by id, or `'all'`.
- `reason` publishes without approval where a workflow covers what was made, as an administrator.
- `name` is what the workspace is called, "Set up" otherwise. It stays in the list, as published.

**Short forms:** `pagesInMain`, `libraryInMain`, `mediaInMain` and `typesInMain` each take a list
and answer the keys. A page or Library item has its type's alias, its name, by language where it
has any, and its values; `down: true`, or some languages, takes it down again in a second
workspace, as what a workspace makes can't be taken down in it. A page that was never published
can't be made this way: write that one with `DocumentRepository`.

**One request at a time:** a site made with `eachPublished: true` takes each change asked of Main
in a workspace of its own and publishes it, whoever asks. One that is refused is answered as it
was, and nothing is published. Inside an `inMain` it joins that workspace. The tests there were
before story 1126 are run this way; a new one uses `inMain`, which publishes once.

What a workspace does otherwise than Main shows in such a test:

- a page made is live, and publishing it again does nothing; to have one that is not, take it down
- a page's own time to go live is refused, as it is everywhere: schedule the workspace
- the list of workspaces, an item's history and the audit log have "Set up" in them
- the site has a components folder of its own, unless the test gives it one

**What stays Main's** is sent with `h`, outside the function: hostnames, the folders types are kept
in, languages, member types, users and groups.

A test that writes to Main any other way is stopped by the harness, naming the request. The set-up
is a change like any other, so a test that counts changes, versions, audit entries or events reads
the count after it, or leaves out those named "Set up".

### Tests that write to Main

Some tests are about a change made straight to Main, or need a draft there. Each says so with the
number of the story that rewrites or removes it: `aboutMain('1123')`
(`tests/support/about-main.ts`) first in the test, or in a file's `beforeAll` for the site it
makes; or `writesMain: '1123'` where every test on a site is. They are listed here with why, and
`tests/main-writes.test.ts` holds this table to them. A new test is not added to it.

| File | Story | Why |
| --- | --- | --- |
| `tests/actions-backoffice.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/affected-items.test.ts` | `1123` | A draft in Main beside what is live, or never published (4 tests) |
| `tests/analytics.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/answers-apart.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/approval-webhooks.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/approvals-accept-cli.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/approvals-cli.test.ts` | `1123` | A draft in Main beside what is live, or never published |
| `tests/approvals-nobody.test.ts` | `1123` | A draft in Main beside what is live, or never published (4 tests) |
| `tests/approvals-remote.test.ts` | `1123` | A draft in Main beside what is live, or never published (2 tests) |
| `tests/approvals.test.ts` | `1123` | A draft in Main beside what is live, or never published (24 tests) |
| `tests/approver-comments.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/audit.test.ts` | `1119` | What a change made straight to Main does, records or refuses (4 tests) |
| `tests/bin-is-frozen.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/block-types-in-use.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/blueprint-announced.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/change-transfer.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/change-without-member-types.test.ts` | `1119` | A page type moved and a member type changed in Main, gathered in one change (9 tests) |
| `tests/change-transfer.test.ts` | `1123` | A draft in Main beside what is live, or never published (4 tests) |
| `tests/change-undo-cli.test.ts` | `1123` | A draft in Main beside what is live, or never published (2 tests) |
| `tests/change-undo.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/changes-announced.test.ts` | `1119` | What a change made straight to Main does, records or refuses (6 tests) |
| `tests/changes-management-api.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/changes.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/commerce-pickers.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/composed-types.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/concurrency.test.ts` | `1119` | What a change made straight to Main does, records or refuses (3 tests) |
| `tests/content-checkpoint.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/content-editing.test.ts` | `1123` | A draft in Main beside what is live, or never published (5 tests) |
| `tests/content-events.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/content-export.test.ts` | `1123` | A draft in Main beside what is live, or never published (2 tests) |
| `tests/content-import.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/content-locked.test.ts` | `1119` | What a change made straight to Main does, records or refuses (15 tests) |
| `tests/content-notifications.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/content-operations.test.ts` | `1123` | A draft in Main beside what is live, or never published (2 tests) |
| `tests/content-query.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/content-revert.test.ts` | `1123` | A draft in Main beside what is live, or never published (3 tests) |
| `tests/content-tree.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/content-types.test.ts` | `1119` | What a change made straight to Main does, records or refuses (3 tests) |
| `tests/covered-in-main.test.ts` | `1119` | What a change made straight to Main does, records or refuses |
| `tests/covered-save-kinds.test.ts` | `1119` | What a change made straight to Main does, records or refuses |
| `tests/covered-save.test.ts` | `1119` | What a change made straight to Main does, records or refuses |
| `tests/definitions-on-every-server.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/developer-route.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/dictionary-changes-cli.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/dictionary.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/documents.test.ts` | `1123` | A draft in Main beside what is live, or never published (15 tests) |
| `tests/element-operations.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/elements.test.ts` | `1123` | A draft in Main beside what is live, or never published (7 tests) |
| `tests/environment-values.test.ts` | `1119` | What a change made straight to Main does, records or refuses (3 tests) |
| `tests/every-change-has-a-place.test.ts` | `1119` | What a change made straight to Main does, records or refuses |
| `tests/expected-import.test.ts` | `1119` | What a change made straight to Main does, records or refuses (3 tests) |
| `tests/field-moved-keeping-its-key.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/file-items.test.ts` | `1123` | A draft in Main beside what is live, or never published (2 tests) |
| `tests/file-systems.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/folder-names.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/ids-ask-what-opening-asks.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/ids-read-one-way.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/import-again.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/import-leaves-what-changed.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/inbox.test.ts` | `1123` | A draft in Main beside what is live, or never published (5 tests) |
| `tests/kinds-in-main.test.ts` | `1119` | What a change made straight to Main does, records or refuses |
| `tests/language-not-here.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/language-permission.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/library-folder-recycle-bin.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/linked-workspaces.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/load/concurrency.load.ts` | `1119` | What a change made straight to Main does, records or refuses |
| `tests/load/large-site.bench.ts` | `1119` | What a change made straight to Main does, records or refuses |
| `tests/load/media-library.bench.ts` | `1119` | What a change made straight to Main does, records or refuses |
| `tests/main-merge-only.test.ts` | `1119` | What a change made straight to Main does, records or refuses |
| `tests/main-settled-cli.test.ts` | `1123` | The same, counted by `upgrade check` and moved by `crombolo upgrade` |
| `tests/main-settled-told.test.ts` | `1123` | The same, moved by a running server, and told of once |
| `tests/main-settled.test.ts` | `1123` | A draft in Main beside what is live, moved at the upgrade |
| `tests/media-access.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/media-deleted-for-good.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/media-history.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/media-language-changes.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/media-language-files.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/media-language-rendering.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/media-rendering.test.ts` | `1119` | What a change made straight to Main does, records or refuses (3 tests) |
| `tests/media-scale-moves.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/middleware-backoffice.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/moved-by-hand-access.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/no-nodes.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/out-of-the-recycle-bin.test.ts` | `1123` | A draft in Main beside what is live, or never published (5 tests) |
| `tests/overview.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/page-access-workspaces.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/page-history-merges.test.ts` | `1119` | What a change made straight to Main does, records or refuses (6 tests) |
| `tests/page-history.test.ts` | `1123` | A draft in Main beside what is live, or never published (4 tests) |
| `tests/page-names.test.ts` | `1123` | A draft in Main beside what is live, or never published (2 tests) |
| `tests/page-starts-varying.test.ts` | `1123` | A draft in Main beside what is live, or never published (7 tests) |
| `tests/pages-in-languages.test.ts` | `1123` | A draft in Main beside what is live, or never published (4 tests) |
| `tests/plain-signal.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/preview-label.test.ts` | `1123` | A draft in Main beside what is live, or never published (3 tests) |
| `tests/preview-link.test.ts` | `1123` | A draft in Main beside what is live, or never published (2 tests) |
| `tests/publish-alone.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/publish-reads-no-addresses.test.ts` | `1119` | What a change made straight to Main does, records or refuses (7 tests) |
| `tests/published-validator.test.ts` | `1123` | A draft in Main beside what is live, or never published (3 tests) |
| `tests/publishing.test.ts` | `1119` | What a change made straight to Main does, records or refuses |
| `tests/read-only-group.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/releases-scheduled.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/restore-after-type-change.test.ts` | `1123` | A draft in Main beside what is live, or never published (5 tests) |
| `tests/restricted-pages-removed.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/revert-serves.test.ts` | `1123` | A draft in Main beside what is live, or never published (3 tests) |
| `tests/routes-backoffice.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/saved-then-started-again.test.ts` | `1119` | A type saved in Main, and what a server that starts after it says (6 tests) |
| `tests/scheduled-clashes.test.ts` | `1119` | What a change made straight to Main does, records or refuses (9 tests) |
| `tests/scheduled-drafts.test.ts` | `1123` | A draft in Main beside what is live, or never published |
| `tests/scheduled-release-drafts.test.ts` | `1123` | A draft in Main beside what is live, or never published |
| `tests/schema-version.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/search-providers.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/second-site.test.ts` | `1124` | The pairs and sequences of operations done in Main |
| `tests/seo-server.test.ts` | `1123` | A draft in Main beside what is live, or never published (2 tests) |
| `tests/served-after-import.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/served-changes.test.ts` | `1119` | What a change made straight to Main does, records or refuses (6 tests) |
| `tests/server-events.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/settings-shows-what-they-may-open.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/shared-page-preview.test.ts` | `1123` | A draft in Main beside what is live, or never published (2 tests) |
| `tests/since-language-taken-down.test.ts` | `1119` | What a change made straight to Main does, records or refuses |
| `tests/site-access.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/site-files.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/site-search-filters.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/site-search.test.ts` | `1123` | A draft in Main beside what is live, or never published (2 tests) |
| `tests/site-staging-again.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/support/many-types.ts` | `1119` | What a change made straight to Main does, records or refuses |
| `tests/support/operation-mixed.ts` | `1124` | The pairs and sequences of operations done in Main |
| `tests/support/operation-site.ts` | `1124` | The pairs and sequences of operations done in Main |
| `tests/support/operation-type-pairs.ts` | `1124` | The pairs and sequences of operations done in Main |
| `tests/support/second-site.ts` | `1124` | The pairs and sequences of operations done in Main |
| `tests/support/staged-together.ts` | `1123` | A draft in Main beside what is live, or never published |
| `tests/support/stops-serving.ts` | `1119` | What a change made straight to Main does, records or refuses |
| `tests/support/two-copies.ts` | `1124` | The pairs and sequences of operations done in Main |
| `tests/support/workspace-operations.ts` | `1123` | A draft in Main beside what is live, or never published |
| `tests/times-settled.test.ts` | `1123` | A time a page or Library item had of its own, moved at the upgrade |
| `tests/transfer-rehearse.test.ts` | `1123` | A draft in Main beside what is live, or never published (3 tests) |
| `tests/translation.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/type-in-use.test.ts` | `1119` | What a change made straight to Main does, records or refuses (3 tests) |
| `tests/type-made-again.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/type-moved-whole.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/type-refused-whole.test.ts` | `1119` | What a change made straight to Main does, records or refuses (7 tests) |
| `tests/types-beside-others.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/types-from-two-servers.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/types-gone.test.ts` | `1119` | What a change made straight to Main does, records or refuses (4 tests) |
| `tests/types-moved-in-main.test.ts` | `1119` | What a change made straight to Main does, records or refuses (2 tests) |
| `tests/undo-cli.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/undo-deletion-whole-branch.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/undo-keeps-others-work.test.ts` | `1119` | What a change made straight to Main does, records or refuses (3 tests) |
| `tests/undo-leaves-down.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/undo-leaves-nothing-out.test.ts` | `1119` | What a change made straight to Main does, records or refuses (3 tests) |
| `tests/undo-never-opens.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/undo-one-after-another.test.ts` | `1119` | What a change made straight to Main does, records or refuses (4 tests) |
| `tests/undo-recycling-whole-branch-cli.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/undo-recycling-whole-branch.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/upgrade-forms-sends.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/upgrade.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/variants.test.ts` | `1123` | A draft in Main beside what is live, or never published (3 tests) |
| `tests/version-names.test.ts` | `1123` | A draft in Main beside what is live, or never published (5 tests) |
| `tests/view-as.test.ts` | `1123` | A draft in Main beside what is live, or never published (3 tests) |
| `tests/views-reload.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/without-approval.test.ts` | `1123` | A draft in Main beside what is live, or never published (3 tests) |
| `tests/workflow-skip.test.ts` | `1123` | A draft in Main beside what is live, or never published (2 tests) |
| `tests/workflows-off.test.ts` | `1123` | A draft in Main beside what is live, or never published (2 tests) |
| `tests/workspace-accepting.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/workspace-designers.test.ts` | `1123` | A draft in Main beside what is live, or never published (2 tests) |
| `tests/workspace-from-another-site.test.ts` | `1123` | A draft in Main beside what is live, or never published (3 tests) |
| `tests/workspace-languages.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/workspace-main-drafts-approval.test.ts` | `1123` | A draft in Main beside what is live, or never published |
| `tests/workspace-main-drafts-languages.test.ts` | `1123` | A draft in Main beside what is live, or never published |
| `tests/workspace-main-drafts.test.ts` | `1123` | A draft in Main beside what is live, or never published (27 tests) |
| `tests/workspace-merge-api.test.ts` | `1119` | What a change made straight to Main does, records or refuses (1 test) |
| `tests/workspace-merge-two.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/workspace-preview.test.ts` | `1123` | A draft in Main beside what is live, or never published (1 test) |
| `tests/workspace-published-whole.test.ts` | `1123` | A draft in Main beside what is live, or never published (3 tests) |
| `tests/workspace-requests-cli.test.ts` | `1123` | A draft in Main beside what is live, or never published |
| `tests/workspace-requests.test.ts` | `1123` | A draft in Main beside what is live, or never published (3 tests) |
| `tests/workspace-rollback.test.ts` | `1123` | A draft in Main beside what is live, or never published (5 tests) |
| `tests/workspace-schema-api.test.ts` | `1123` | A draft in Main beside what is live, or never published (4 tests) |
| `tests/workspace-shared-every-language.test.ts` | `1123` | A draft in Main beside what is live, or never published (8 tests) |
| `tests/writers-to-main.test.ts` | `1119` | What a change made straight to Main does, records or refuses |

## Refusals and server errors

Story 948: a test cannot pass by doing nothing. `tests/support/isolate.ts`, which every
`bun test` run loads first, settles what the servers answered after each test
(`tests/support/answers.ts`), and fails the test on either of these:

- **A change refused that the test never looked at.** Every change sent with the harness's
  `put`, `post`, `del` or `call` whose answer is 400 or more has to be looked at: its status,
  its headers or its body. The failure names the call, the answer and the line that sent it.
- **A server error,** whoever sent the request and whether or not the test looked: a 500, or a
  request the server threw on. The failure holds what was logged or thrown. A 501, 502, 503 or
  504 is an answer the server chose, so it counts as a refusal and not as this.

**A test that expects a refusal** says which:

```ts
expect((await h.del(`${V1}/document/${key}`)).status).toBe(404)
```

**A test that sets something up** says it was done, `expect((await h.put(…)).status).toBe(200)`,
or has it fail by itself. `h.json(…)` throws on any refusal, saying what was answered.

**A test about a server error** says so with `expectServerError('GET /broken')`, part of the
method and path or of the error, or a pattern. It fails if that error never comes, and any
other server error still fails it. Each is in the table below, with why, and
`tests/answers.test.ts` holds the table to the tests.

A request still being answered when its test ends has a second to answer. One that takes longer,
or that a file's `afterAll` sends, fails the next test to end, or the run, naming the line it
came from. A request cut short because its server was closed, or because the caller left, is no
fault.

Servers are watched when they start from the harness (`signedInServer`, `bootServer`,
`createServer`), so a test takes `createServer` from there and not from `@crombolo/server`,
which the same file checks. Not watched: a server in a process of its own, as the integration
suite's sites and the browser suite's are, and a request a test sends other than through the
harness's own calls, which is held to server errors but not to refusals.

### Tests about server errors

| File | Test | Why |
| --- | --- | --- |
| `tests/large-change.test.ts` | a merge that fails at its end leaves Main, its records and the workspace as they were | the database fails part-way on purpose, to see nothing left of the merge |
| `tests/definitions-edit-whole.test.ts` | that throws once a type is written changes nothing, and goes in when sent again | the save fails part-way on purpose, to see nothing left of it |
| `tests/definitions-edit-whole.test.ts` | whose files can’t be kept, its rows all written, changes nothing and says why | the store refuses the files on purpose, to see nothing left of the edit |
| `tests/restore-is-a-change.test.ts` | stopped halfway, nothing is left of it, and it can be restored after: … | the publish is stopped on purpose, to see nothing left of the change |
| `tests/version-once-committed.test.ts` | nobody else is told of it before the commit, nor after a publish that fails | the publish is stopped on purpose, to see what the server says of its types afterwards |
| `tests/reopened-whole.test.ts` | is not undone where the workspace can’t be made | the workspace fails to open on purpose, to see nothing undone |
| `tests/islands.test.ts` | a function as a prop is a template error naming it | what a page may not give an island fails the page |
| `tests/developer-preview.test.ts` | of a template that throws carries the script, and its report what threw | a page's template throws, to see its report |
| `tests/users.test.ts` | invitations: without a way to send them, nobody can be invited | an invitation that cannot be sent is answered 500, as Umbraco's API answers it |
| `tests/telemetry.test.ts` | a page’s request, render and statements are one trace, and its log lines carry it | a page's template throws, to see its log line under the request's trace |
| `tests/after.test.ts` | failure is logged with the reference the visitor was given, and no query | the site's route throws, to see the reference it is logged under |
| `tests/after.test.ts` | template may not call it, though a middleware is round it | a mistake in the site's code, which fails the page |
| `tests/live-reload.test.ts` | a template error shows the code around its line and the components rendering | a page's template throws, to see the error page |
| `tests/live-reload.test.ts` | with live reload off, pages carry nothing and the stream is not there | a page's template throws, to see the error page without its details |
| `tests/extension-isolation.test.ts` | T14: one that throws, hangs or exits fails its call, the site keeps serving, and it is started again | the extension throws, exits and hangs, and calls fail until it is started again |
| `tests/workspace-middleware.test.ts` | answers outright, rewrites, redirects, and may call next() twice | mistakes in the site's middleware, which fail the request |
| `tests/workspace-middleware.test.ts` | streams bodies both ways, read by it or not | the middleware uses up a body and passes it on, which fails as it does on the live site |
| `tests/workspace-middleware.test.ts` | one that throws, overruns or stops its process answers the error page | the site's middleware fails in each way it can, to see the error page |
| `tests/workspace-middleware.test.ts` | runs its last good set, and with none answers the error page naming the file | the site's middleware cannot be loaded, to see the error page |
| `tests/workspace-middleware.test.ts` | one that could not be brought up to date with Main answers nothing until it is | the database refuses once on purpose, to see nothing answered without the middleware |
| `tests/middleware.test.ts` | a rewrite into crombolo's own endpoints is refused | a mistake in the site's middleware, which fails the request |
| `tests/middleware.test.ts` | may not rewrite: which page renders is already decided | a mistake in the site's middleware, which fails the request |
| `tests/middleware.test.ts` | a middleware that throws answers the error page with a reference | the site's middleware throws, to see the error page |
| `tests/middleware.test.ts` | one that overruns the chain's limit fails; crombolo's own rendering does not count | the site's middleware overruns its time, to see it stopped |
| `tests/bundle-permissions.test.ts` | runs on first boot, approved by the site's code; disabled, its routes and screens are off until enabled | the extension's route asks for what it was not permitted and does not catch the refusal |
| `tests/workspace-routes.test.ts` | take a body whatever its type, and pass their answer on as it was sent | the site's routes throw, and answer with what is not an answer |
| `tests/email.test.ts` | nobody can be invited, and the refusal says what to configure | an invitation that cannot be sent is answered 500, as Umbraco's API answers it |
| `tests/email.test.ts` | a provider that refuses leaves the user created rather than failing the request | an invitation that cannot be sent is answered 500, as Umbraco's API answers it |
| `tests/site-sends.test.ts` | does not leave when it refuses, throws or runs out of time | the site's action throws, to see that nothing is sent |
| `tests/site-sends.test.ts` | a route’s leaves once it answers, and not when it refuses, fails or overruns | the site's route throws, to see that nothing is sent |
| `tests/site-sends.test.ts` | is listed and not sent, by … | the site's action throws, to see that nothing is sent off the live site |
| `tests/page-logic.test.tsx` | an unsafe redirect is a template error, not a redirect | a mistake in the site's code, which fails the page |
| `tests/page-logic.test.tsx` | a server error renders the error page with a reference and no details | a page's template throws, to see the error page |
| `tests/page-logic.test.tsx` | with details shown, a server error names its message and template line | a page's template throws, to see the error page |
| `tests/site-staging-again.test.ts` | one that fails halfway leaves the workspace as it was | what is staged is stopped part-way on purpose, to see that nothing is left of it |
| `tests/post-activity.test.ts` | refused, says which fields and why; one that threw, what | the site's action throws, to see what its report says |
| `tests/site-backoffice.test.ts` | a route runs as the signed-in user, and its queries know them; a page’s know nobody | the site's own route throws, to see the reference it is answered with |
| `tests/server-actions.test.ts` | a function from anywhere but components/actions/ fails the render, naming the folder | a mistake in the site's code, which fails the page |
| `tests/custom-tables-site.test.ts` | a listing that is not a module of functions refuses the boot, and a failing query is named | the site's own query fails, to see it named |
| `tests/media-import-hosted.test.ts` | a site that cannot write the file down says so, and it is not passed over | the server's temporary folder is taken away, to see the command say the file was not taken |
| `tests/async-rendering.test.ts` | a page past the time limit fails as a template error naming it, and its signal aborts | a page overruns its time, to see it stopped |
| `tests/site-forms-served.test.ts` | one that cannot be read fails the pages that draw it, and no other | a mistake in the site's code, which fails the page that draws the form |
| `tests/component-middleware.test.ts` | one that throws or overruns answers the error page, and lets nobody past | the site's middleware throws and overruns, to see nobody let past |
| `tests/component-middleware.test.ts` | files that could not be loaded are never passed over | the site's middleware cannot be loaded, to see nobody let past |
| `tests/blueprint-folders.test.ts` | a merge that fails makes no folder, and goes through once it can | a merge is stopped part-way on purpose, to see nothing left of it |
| `tests/developer-logs.test.ts` | has Crombolo’s errors of it, though it could not be drawn | a page's template throws, to see its report |
| `tests/extension-functions.test.ts` | does not run where the action refused, or threw; it does where it answered | the site's action throws, to see that nothing is sent |
| `tests/form-posts.test.ts` | one accepted and then refused, thrown or sent nowhere safe is taken back, its file too | the site's action throws or redirects somewhere unsafe, to see its entry taken back |
| `tests/form-posts.test.ts` | an action written for one type is refused on a form of another, drawn, posted and checked | a mistake in the site's code, which fails the page and the post |
| `tests/form-posts.test.ts` | a form’s action given to a form written by hand, or to an island, fails the page | a mistake in the site's code, which fails the page |
| `tests/form-posts.test.ts` | is run by … | the site's action throws, to see that nothing of its post is kept off the live site |
| `tests/type-refused-whole.test.ts` | leaves no type in a workspace | a workspace's file cannot be written, to see that no type is left |
| `tests/type-moved-whole.test.ts` | leaves a … | the schema store fails, or a file is where a folder would go, to see nothing deleted or moved |
| `tests/type-moved-whole.test.ts` | leaves a workspace’s … | a workspace's files cannot be written, to see its type kept |

## One database only

Story 085: every behaviour is proven on SQLite and on Postgres. CI runs the unit suite on
both on every push to `main` (conformance included, `tests/remote-conformance.test.ts`), and
the integration files where the database matters on both. A test that runs on one database
only is in the table below, with why it cannot run on the other, and
`tests/dialect-skips.test.ts` fails on one that is not, or a row whose test is gone. It
finds `test.skipIf(dialectUnderTest !== …)`, a helper made from one, and the integration
suite's `skipIf(onPostgres)` and `skipIf(!onPostgres)`; an early `if (dialectUnderTest !== …) return` is refused
outright, since it passes without running.

The browser suite runs on SQLite alone: it proves the back office's screens, which reach
the database only through the API both unit suites prove. Of the integration suite,
`bun run test:integration:postgres` runs `first-boot`, `upgrade`, `server-roles`, `restart`,
`workspaces`, `change-transfer`, `cli-site`, `workflows`, `no-workflows`, `actions-workspaces`,
`no-interceptions`, `forms` and `routes` on Postgres, each site with a database of its own
(`tests/integration/support/database.ts`); the rest drive the command line, its output and
files, where the database plays no part.

| File | Test | Runs on | Why |
| --- | --- | --- | --- |
| `tests/approvals.test.ts` | the two branches of a split approved at the same moment both count, and the join is reached | postgres | row locks taken by decisions at the same moment are Postgres's; SQLite has one writer, so two decisions already run one after the other, and the outcome is proven on both by the shapes tests beside it |
| `tests/approvals.test.ts` | an approval and a send-back at the same moment: one wins, and nothing waits that nothing will reach | postgres | row locks taken by decisions at the same moment are Postgres's; SQLite has one writer, so two decisions already run one after the other, and the outcome is proven on both by the shapes tests beside it |
| `tests/back-office-nodes.test.ts` | two api nodes past the limit are named once in the log and in the Servers check | postgres | roles split across processes sharing one database, which the suite's in-memory SQLite, one per process, cannot be; the words and the counting are proven on both, without a database |
| `tests/back-office-nodes.test.ts` | a node replaced by another within the limit warns nobody | postgres | roles split across processes sharing one database, which the suite's in-memory SQLite, one per process, cannot be; the words and the counting are proven on both, without a database |
| `tests/back-office-nodes.test.ts` | a node that crashed, and is still listed until it ages out, is not live | postgres | roles split across processes sharing one database, which the suite's in-memory SQLite, one per process, cannot be; the words and the counting are proven on both, without a database |
| `tests/back-office-nodes.test.ts` | crombolo status names them, and /health stays 200 | postgres | roles split across processes sharing one database, which the suite's in-memory SQLite, one per process, cannot be; the words and the counting are proven on both, without a database |
| `tests/definitions-waiting.test.ts` | so it is with a server that watches its files, and another beside it | sqlite | two processes at once hold off one another by `Schema` on Postgres; on SQLite it holds nothing between them, which is what is tried |
| `tests/definitions-waiting.test.ts` | a save made while another process changes the files keeps both | sqlite | as the row above: on Postgres the other process waits for the save |
| `tests/site-replace.test.ts` | goes through though a type is saved while it does, which waits for it (story 1069) | postgres | a replace has a connection of its own, and SQLite takes one write at a time: the save would keep the one process both run in from going on |
| `tests/postgres-in-config-cli.test.ts` | the dialect said in the config alone | postgres | a site on SQLite says nothing in its config: that is the default (story 1289) |
| `tests/cache-notify.test.ts` | SQLite (sqlite) | sqlite | SQLite has nothing to listen on: this proves appending notifies nobody, where Postgres's twin below proves it notifies |
| `tests/cache-notify.test.ts` | two nodes over one database (postgres) | postgres | LISTEN/NOTIFY between two nodes is Postgres's; SQLite's nodes poll, which the row above covers |
| `tests/concurrency.test.ts` | another node holding the lock times the wait out through Postgres itself | postgres | the wait is Postgres's `lock_timeout` on an advisory lock; SQLite's locks are in-process, proven by the rest of the file on both |
| `tests/concurrency.test.ts` | waiters queue in-process, so a small pool cannot starve the holder | postgres | only Postgres has a connection pool to starve |
| `tests/concurrency.test.ts` | a transaction holds the write lock from its start, so another’s commit cannot fail its write | sqlite | SQLite's write lock is the file's, taken by `BEGIN IMMEDIATE`; Postgres locks rows, with no upgrade to fail |
| `tests/concurrency.test.ts` | a read-only connection still reads in a transaction | sqlite | a read-only SQLite handle cannot take the write lock, so its transactions begin deferred; Postgres's read-only connections are proven by the held-locks tests |
| `tests/content-checkpoint.test.ts` | it never waits for a writer, and never sees what a writer has not committed | sqlite | the reader is a SQLite snapshot of the file under WAL; Postgres's reads are MVCC, with nothing to wait for |
| `tests/content-export-moved.test.ts` | says what it took away and what it left, in words and in -o json | sqlite | the command opens the site's own SQLite file. What it says is the same on both, and what goes and stays is tried on both |
| `tests/import-keeps-what-was-saved.test.ts` | an import that lost its lock is finished by the sync of a server that has it, and ends | postgres | a lock is a transaction of its own, which can be lost under its work, only on Postgres; SQLite's locks are in-process |
| `tests/locks-lost.test.ts` | work longer than the database waits for a silent one keeps its lock | postgres | a lock is a transaction of its own, which can be lost under its work, only on Postgres; SQLite's locks are in-process |
| `tests/locks-lost.test.ts` | lost before the commit, nothing is written, and it is said and logged | postgres | a lock is a transaction of its own, which can be lost under its work, only on Postgres; SQLite's locks are in-process |
| `tests/locks-lost.test.ts` | a server that stood still for longer than the database waits writes nothing | postgres | a lock is a transaction of its own, which can be lost under its work, only on Postgres; SQLite's locks are in-process |
| `tests/locks-lost.test.ts` | found lost while the work goes on, it begins nothing more | postgres | a lock is a transaction of its own, which can be lost under its work, only on Postgres; SQLite's locks are in-process |
| `tests/locks-lost.test.ts` | lost after the commit, what was written stands and is answered as done | postgres | a lock is a transaction of its own, which can be lost under its work, only on Postgres; SQLite's locks are in-process |
| `tests/locks-lost-files.test.ts` | an import whose content is in takes the lock again, puts them in and is done, but for one changed meanwhile | postgres | a lock is a transaction of its own, which can be lost under its work, only on Postgres; SQLite's locks are in-process |
| `tests/locks-lost-files.test.ts` | an import that can’t have it again puts none, says its content is in, and keeps all a finish needs | postgres | a lock is a transaction of its own, which can be lost under its work, only on Postgres; SQLite's locks are in-process |
| `tests/locks-lost-files.test.ts` | an undo of an import puts none back, says its content is, and is finished later | postgres | a lock is a transaction of its own, which can be lost under its work, only on Postgres; SQLite's locks are in-process |
| `tests/locks-lost-files.test.ts` | a published media file isn’t put over what another server put there | postgres | a lock is a transaction of its own, which can be lost under its work, only on Postgres; SQLite's locks are in-process |
| `tests/locks-lost-files.test.ts` | the first loses its lock: it is refused, and the second is published | postgres | a lock is a transaction of its own, which can be lost under its work, only on Postgres; SQLite's locks are in-process |
| `tests/held-locks.test.ts` | with the pool exhausted, a statement answers busy in bounded time and runs once one is free | postgres | only Postgres has a connection pool to exhaust; SQLite's one connection is the in-process queue the rest of the file proves on both |
| `tests/held-locks.test.ts` | with the pool exhausted, the token route answers busy, and answers again once it is free | postgres | the same pool, through the server |
| `tests/held-locks.test.ts` | a merge holds two connections, not one for each lock it takes | postgres | it counts Postgres's pooled connections; SQLite has one |
| `tests/harness-isolation.test.ts` | leaves a database a cold rebuild would not tell apart | postgres | it proves the Postgres harness's truncate fast path; SQLite's database is new for every test |
| `tests/large-change-sets.test.ts` | a merge wakes the worker once for its pages, not for each | postgres | the worker is woken through Postgres's `pg_notify`, which is what is counted; SQLite has no worker to wake |
| `tests/maintenance.test.ts` | nodes while the database moves (sqlite) | sqlite | the database is a file the operator moves or replaces under running nodes; a Postgres database does not move under them |
| `tests/media-history-moves.test.ts` | staged into another site it arrives as one version, with the current files | sqlite | two sites at once need a database each, and the Postgres suite gives a test file one |
| `tests/media-history-moves.test.ts` | an import that replaces a file keeps the one before, and undoing it puts it back | sqlite | two sites at once need a database each, and the Postgres suite gives a test file one |
| `tests/commands-partly-restored.test.ts` | health and status answer where the database was left unreadable | sqlite | only a SQLite file can be left half copied; `pg_restore` puts a Postgres database back in one transaction |
| `tests/restore-cut-short.test.ts` | a restore whose pg_restore fails has written nothing, so the site starts (story 952) | postgres | `pg_restore` is Postgres's tool; a SQLite restore that fails before it writes is proven in `tests/backup.test.ts` |
| `tests/run-databases.test.ts` | the databases of a run | postgres | it runs the test runner and looks at what is left on the Postgres server; a SQLite run is in memory and leaves nothing. Which names are dropped is proven on both |
| `tests/schema-boot.test.ts` | two nodes on one database: newer files win, the older node reads, refuses writes, and sees publishes | postgres | two nodes need one shared database, and the suite's SQLite is in memory |
| `tests/search.test.ts` | passes over a page a delete holds, so the two never deadlock (story 701) | postgres | row locks taken in an order are Postgres's; SQLite has one writer, so the indexer and a delete never hold a row each |
| `tests/server-roles.test.ts` | a web node refuses a database nothing has migrated | sqlite | a SQLite file that is not there yet; on Postgres the same refusal is `tests/integration/server-roles.integration.ts`'s first test |
| `tests/status.test.ts` | says there is no database yet, and does not make one | sqlite | a SQLite file that is not there, and must not be made; a Postgres database is always there to ask |
| `tests/status.test.ts` | says which Settings cards need a secret that is not set (story 602) | sqlite | asked of a site with no database, which only SQLite can be; the cards depend on the config, not the dialect |
| `tests/status.test.ts` | reads a database that exists with nothing in it, and installs nothing | sqlite | an empty SQLite file, which opening must not install into; a Postgres database is not a file that can be found empty, and installing into an empty one is `migrations.test.ts`'s, on both |
| `tests/table-types.test.ts` | the table types | postgres | `tables.gen.ts` is written from Postgres's catalogue, the stricter of the two |
| `tests/upgrade-killed.test.ts` | a server of the same release started beside the upgrade waits for it, and ends it once it is killed | postgres | it is two servers starting on one database, which wait for each other through Postgres's advisory lock; a SQLite site is upgraded by one, and its killed upgrades are tried on both by the test beside it |
| `tests/upgrade.test.ts` | serves reads throughout, then reports 503 and refuses writes after the cut-over | sqlite | the server and the command line share one SQLite file, and its backup is the file's copy; on Postgres the cut-over under a serving node is `schema-boot.test.ts`'s two nodes |
| `tests/webhooks.test.ts` | two nodes draining the queue at once deliver each event once | postgres | two nodes need one shared database, and the suite's SQLite is in memory |
| `tests/worker.test.ts` | an api node and a worker (postgres) | postgres | an api node and a worker need one shared database, and the suite's SQLite is in memory |
| `tests/custom-tables.test.ts` | the files sit beside crombolo’s, and the pre-upgrade backup holds them | sqlite | a site's and a bundle's tables are SQLite files of their own; on Postgres they are schemas in the one database, which the file proves on both |
| `tests/database-move.test.ts` | a site with pages, media, history, people, a workspace and tables of its own moves, every row with it | postgres | a move copies a SQLite site onto a Postgres server, which only the Postgres run has; what is refused before one is reached runs on both |
| `tests/database-move.test.ts` | a database that is not empty is refused, changing nothing on either side | postgres | a move copies a SQLite site onto a Postgres server, which only the Postgres run has; what is refused before one is reached runs on both |
| `tests/database-move.test.ts` | a dry run says what it would copy, and the command asks first; neither changes anything | postgres | a move copies a SQLite site onto a Postgres server, which only the Postgres run has; what is refused before one is reached runs on both |
| `tests/database-move.test.ts` | a copy that fails drops what it made, and the site stays on SQLite | postgres | a move copies a SQLite site onto a Postgres server, which only the Postgres run has; what is refused before one is reached runs on both |
| `tests/workspace-action-posts.test.ts` | with no process, as a database in memory has, its own action runs here | sqlite | a workspace renders and posts on the node only where its database cannot be opened from another process, an in-memory SQLite; on Postgres it always has a process, which the rest of the file proves on both |
| `tests/workspace-routes.test.ts` | run on the node where no other process can open the database | sqlite | a workspace's routes run on the node only where its database cannot be opened from another process, an in-memory SQLite; on Postgres it always has a process, which the rest of the file proves on both |
| `tests/workspace-middleware.test.ts` | runs on the node where no other process can open the database | sqlite | a workspace's middleware runs on the node only where its database cannot be opened from another process, an in-memory SQLite; on Postgres it always has a process, which the rest of the file proves on both |
| `tests/workspace-islands.test.ts` | with no process, as a database in memory has, they are built and served the same | sqlite | only a SQLite database in memory leaves a workspace with no process of its own; on Postgres each has one |
| `tests/workspace-requests.test.ts` | the last stages of two workflows approved at the same moment merge it exactly once | postgres | row locks taken by decisions at the same moment are Postgres's; SQLite has one writer, so two decisions already run one after the other, and the outcome is proven on both by the shapes tests beside it |
| `tests/workspace-requests.test.ts` | the last approval and a withdraw at the same moment: one wins, merged or withdrawn and never both | postgres | row locks taken by decisions at the same moment are Postgres's; SQLite has one writer, so two decisions already run one after the other, and the outcome is proven on both by the shapes tests beside it |
| `tests/workspace-publish-request.test.ts` | two publishers: one publishes it, and it is told once | postgres | row locks taken at the same moment are Postgres's; SQLite has one writer, so the two already run one after the other, and each outcome is proven on both by the tests beside it |
| `tests/workspace-publish-request.test.ts` | published against withdrawn: one of the two happens, whole | postgres | row locks taken at the same moment are Postgres's; SQLite has one writer, so the two already run one after the other, and each outcome is proven on both by the tests beside it |
| `tests/workspace-holds.test.ts` | a merge by hand and an opening: one wins, merged or opened and never both | postgres | row locks taken at the same moment are Postgres's; SQLite has one writer, so the two already run one after the other, and each outcome is proven on both by the tests beside it |
| `tests/integration/first-boot.integration.ts` | a database the previous release left is upgraded by `crombolo upgrade`, and then starts | sqlite | the rewind to the last release edits SQLite's file; on Postgres the same upgrade is `tests/upgrade-from-release.test.ts`, from a real release's database |
| `tests/integration/server-roles.integration.ts` | a worker is refused on a database it cannot share | sqlite | the refusal is SQLite's: a worker needs a database other processes share, which on Postgres it has, as the row below shows |
| `tests/integration/server-roles.integration.ts` | a worker applies no bundle, starts with no site, and answers health alone | postgres | a worker needs Postgres, and is refused on SQLite, as the row above shows |
| `tests/integration/upgrade.integration.ts` | restoring the backup puts the database back before the upgrade | sqlite | a SQLite backup is a file to copy back; a Postgres one is the operator's own dump, restored with their own tools |
| `tests/integration/cli-site.integration.ts` | Run on Postgres: the site moved in place serves the same page | postgres | the walkthrough moves a SQLite site onto a Postgres server, which only the Postgres run has to move it to |
| `tests/workspace-saved-while-publishing.test.ts` | a save on another server (postgres) | postgres | two servers sharing one database and its advisory locks; SQLite's schema lock is one process's, and the same saves on one server are proven on both |

## Running the tests

Every test command comes in two forms: on the host, and the same suite inside a
container over the mounted source.

| On the host             | In Docker                      | Runs                                                                |
| ----------------------- | ------------------------------ | ------------------------------------------------------------------- |
| `bun test`              | `bun run docker:test`          | the default dialect, SQLite                                         |
| `bun run test:sqlite`   | `bun run docker:test:sqlite`   | SQLite, pinned; starts no database                                  |
| `bun run test:postgres` | `bun run docker:test:postgres` | Postgres; brings the `db` container up itself                       |
| `bun run test:all`      | `bun run docker:test:all`      | both dialects in sequence — **the real gate**                       |
| `bun run test:browser`  | `bun run docker:test:browser`  | the Playwright suite; Chromium in the container, Chrome on the host |
| `bun run test:load` | `bun run docker:test:load` | concurrent editing on both dialects (the container script runs both); CI on a release commit only |
| `bun run test:bench` | `bun run docker:test:bench` | the large-site budgets on both dialects (the container script runs both); CI on a release commit only |
| `bun run test:integration` | `bun run docker:test:integration` | the CLI end to end — creating a site, content transfer, the server roles and the upgrade; `bun test` does not collect these |

Each container service takes a command override, so a single file is
`docker compose run --rm cms-test-sqlite bun test tests/redirects.test.ts`.

The host and container runs set identical environments, from one anchor in
`compose.yaml`, so they test the same thing. The container is slower — the source
is a bind mount, which costs roughly 50% on macOS — so the host commands are the
ones to use while working, and the Docker ones when you want to know it passes
somewhere other than your machine.

`test:ci` is the one command with no twin, on purpose: it exists so the CI workflow
can supply the dialect through job environment, and in a container the dialect *is*
the service you pick, so `docker:test:sqlite` and `docker:test:postgres` together
are that matrix.

The browser suite has its own image (`docker/Dockerfile.browser`): Playwright's
official image, which pins the browser system libraries to the Playwright version,
with Bun copied in to run the server under test. Its tag must track the
`@playwright/test` version, and `tests/docker.test.ts` fails if it drifts. It also
gets its own `node_modules` volume, because that image is Debian and the CMS image
is Alpine — one install cannot serve both. **One behaviour differs there**: the host
run drives installed Google Chrome (`channel: 'chrome'`), and the container cannot,
because Google publishes no Linux arm64 build of Chrome. The container sets
`CROMBOLO_BROWSER_CHANNEL=''` and gets Playwright's bundled Chromium instead.

The suite drops and recreates the `public` schema between servers, so it is given
a database of its own: the stack provisions `crombolo` for the CMS and
`crombolo_test` for the tests. The CMS container can stay up during a test run
without the two colliding. Don't run a host and a container Postgres suite at the
same time, though — they share that one database.

The Postgres runs use `--timeout 20000`. They are roughly four times slower than
SQLite's private in-memory databases and every test boots a server — migrations,
then a seed — so several sit at one to two seconds. Bun's 5s default leaves too
little headroom, and the heaviest tests time out when the host is busy rather than
when anything is wrong. The local SQLite run (`bun run test`) uses `--timeout 10000`
for the same reason: its tests that start the command line sit near the default when six
shards share the host. CI's SQLite jobs use `--timeout 20000` as its Postgres jobs do: a
shared runner stalls a test by three to nine seconds now and then (the same test differs by
that much between two passing runs), which took a one-second test past ten seconds twice
while v0.107.0 was cut.

Both dialects are exercised from day one, and it has paid for itself: it caught
`SET search_path` not surviving Bun's connection pool, Postgres refusing to infer
a type for `? IS NULL`, and — the subtle one — Postgres normalising `uuid` values
to lowercase while SQLite stores them verbatim.

Individual Postgres tests **skip** rather than fail when no server is reachable,
so a clone without Docker can still run `bun test` and `test:sqlite` and is never
blocked. A skip is not a pass, though: `test:all` is the gate. To point at a
Postgres of your own instead, set `CROMBOLO_POSTGRES_URL` and run `bun test`
directly with `CROMBOLO_DB=postgres`.

## How the test containers work

`compose.yaml` holds Postgres, a single-node CMS, and one service per test shape.
Anything larger than a single node — an editor and a pool of renderers behind a
balancer — belongs to the enterprise distribution.

The three test services sit behind the `test` profile, so `docker compose up`
never starts them; they run only when a `docker:test:*` script asks for one.
`cms-test-sqlite` is built from an anchor that carries the image and the mount but
no `depends_on`, so a SQLite run starts no Postgres at all — whereas `cms-test`
declares the database and `docker compose run` brings it up and waits for its
health check.

`db:up` deliberately does **not** tear anything down: `test:postgres` calls it,
and a test run is meant to leave anything else you have running alone. Postgres
is on `localhost:5433` rather than 5432, which is normally a local install, so the
stack stays clear of one.

Running a single Postgres test file, override the command **with the timeout**:

```sh
docker compose run --rm cms-test bun test --timeout 20000 tests/users.test.ts
```

`docker compose run` replaces the service's `command`, so omitting it silently
drops back to bun's 5s default — which most Postgres tests in this suite cannot
meet.

The teardown passes `--remove-orphans`, which also clears the one-off containers
`docker compose run` leaves behind when it is interrupted: every `docker:test:*`
script uses `run`, and a plain `down` does **not** remove those. A survivor keeps
its old environment, so it will happily answer `docker compose exec` and `logs`
with stale values long after the compose file changed. It names the `test` profile
for the same reason `down` needs one at all — `docker compose down` acts on the
**active profile selection only**.

The repository is **bind-mounted** at `/app` rather than copied into the image, so
an edit on the host is visible in the container, in `packages/**` as much as in
`apps/site`. The image itself holds only the Bun runtime and the entrypoint, so it
is rebuilt only when `docker/Dockerfile.cms` or the entrypoint changes.

`node_modules` is the exception: it is a named volume, not part of the mount,
because the host's install holds macOS binaries that cannot run in the container.
The entrypoint runs `bun install --frozen-lockfile` into it whenever `bun.lock`
differs from the one it was last installed from (a hash kept in the volume), not
only on the first boot. A volume left behind the lockfile still starts, but the
workspace links that come through the mount (`packages/*/node_modules`) then point
at packages it never installed, and fail only when something imports one.

The browser suite has an image of its own, because it needs browsers and because
that image is Debian where the CMS image is Alpine — one install cannot serve
both, hence a second `node_modules` volume. Its Playwright tag must match the
`@playwright/test` the project installs, which `tests/docker.test.ts` asserts.

One thing worth knowing about `output/`: the test services put their views, media
and logs there, and `output/` is inside the mounted repository — so anything else
running under `bun --watch` against the same checkout sees every file a test run
writes as a source change. When the dev server and a suite shared a checkout this
way, the SQLite suite went from 140 seconds to **1,834**, and Postgres from five
minutes to **three and a half hours**, with tests failing on timeouts that had
nothing wrong with them. Worse, a timeout landing inside `resetPostgresSchema`
left the database with no `public` schema and every later file failed with `no
schema has been selected to create in`. The reset is one transaction now, so an
interrupted one rolls back instead of cascading.

---
