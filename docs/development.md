# Developing Crombolo

How Crombolo is built, how to work on it, and where each design document is. To make a
site, follow [Getting started](../README.md#getting-started) in the README instead.

## What is in the box

| | |
| --- | --- |
| **The back office** | Umbraco's back-office app, built from Crombolo's fork of its 18.2.0 client and served by Bun: content, media, members, document and media types, templates, data types, dictionary, log viewer, users and permissions |
| **Templates** | React-style `.tsx` components rendered on the server to HTML, with no React dependency, no virtual DOM and no hydration; layouts, partials, and islands for the parts that need the browser |
| **Schema as code** | Page, block and media types as TypeScript files beside their templates, reviewed in a pull request; the back office's type editor writes the same files |
| **The API** | The Management API the back office speaks, built contract-first from its OpenAPI document, and Umbraco's Delivery API for apps |
| **Upgrades** | Check, fix, then cut over, with older nodes serving reads throughout a rolling deploy |
| **Scaling out** | One process, or editor, visitor and background-job nodes on one Postgres database ([running a cluster](operations.md#running-a-cluster)) |
| **Site size** | Measured on both engines in every release up to 25,000 pages in three cultures on one node, and weekly at 100,000 ([supported workloads](performance.md#supported-workloads-and-resources)) |
| **Content transfer** | Export, check and import content between environments as files; a whole site in one file |
| **Bundles** | npm packages that add back-office screens, content and server code; install from the Marketplace or with `bun add` |
| **Data of your own** | Tables of the site's own, migrated with it and queried with Kysely from pages and routes ([custom tables](data-model.md#custom-tables)) |
| **Storage** | SQLite or Postgres; media on the file system, S3 or Azure, with protected media for members |
| **Forms** | Form building in core: a designer, entries, and workflows on a retrying queue |
| **E-mail** | Opt-in, over Resend, Postmark, Amazon SES or an endpoint of your own |
| **A shop** | Opt-in: pages sell what a commerce platform holds, Shopify first, with the platform's checkout ([commerce](commerce.md)) |
| **Also** | Redirects, members and public access, hostnames and languages, search, SEO, approval workflows, an audit log, and git from the back office |

It is a poor fit if you need Umbraco packages or plugins (they do not run here),
Razor views, SQL Server, or client-side React with hydration out of the box.

---

## Building a site

`crombolo init --template list` lists the templates. `demo/harbourstone` is a fictitious coastal distillery: a home page, an
about page, its range of bottlings and a contact form, with photographs.
`demo/plain-signal` is a mock AI magazine for a general reader: sections,
articles on real advances with credited photographs and their sources, a
sub-editor then editor approval workflow, and a contact form drawn by an
island. `demo/crombolo` is a full site about Crombolo itself, in English and
Spanish: a home page built from blocks, features filtered by category, people
from the Library, a blog with tags and paging, search and a contact form. The
others are `basic` (one page type, one view, one page), `starter` (a header, a
footer and a two-column layout to restyle), `next` and
`demo/harbourstone-next`, which add a Next.js front end in `web/`
([`docs/delivery-api.md`](delivery-api.md), "A Next.js front end"), and
`demo/harbourstone-spa`, Harbourstone as a single-page app that runs in the browser
([`docs/delivery-api.md`](delivery-api.md), "A single-page app").

### Once it runs

- Each `crombolo start` prints a new password; set `CROMBOLO_ADMIN_PASSWORD` in the
  site's `.env` to keep one ([first boot](operations.md#first-boot)).
- Templates are in `components/`, content types in `schema/`, and settings in
  `crombolo.config.ts` and `.env` ([configuration](configuration.md)).
  Editing a template is picked up without a restart.
- [Writing components](writing-components.md) is the cookbook for
  templates, and [rendering](rendering.md) the reference.
- To run on Postgres, scaffold with `crombolo init --postgres`, and
  point `CROMBOLO_POSTGRES_URL` in the `.env` it writes at your database; a site
  begun on SQLite moves with `crombolo database move --to postgres`
  ([moving to Postgres](operations.md#moving-to-postgres)).
- To move a site between machines or environments, `crombolo site export`
  and `crombolo site import`, or `crombolo pull` and `push` against a running
  site ([content transfer](content-transfer.md)).

---

## Crombolo development

**For changing Crombolo itself.** To build a site you need none of this.

Everything in this section runs from the root of a clone of this repository.
None of these scripts exists in a site made with `init`, which uses
`crombolo start`.

### Set up on macOS

You need:

- **Bun 1.3 or later:** `curl -fsSL https://bun.sh/install | bash`, or `brew install oven-sh/bun/bun`.
- **Node 24 and npm 11**, only to build the back office: `brew install node@24`. It is
  built from Crombolo's fork of Umbraco's client by that client's own scripts
  ([backoffice hosting](backoffice-hosting.md#the-fork-of-umbracos-client)). A
  site needs neither Node nor npm.
- **Docker with Compose v2**, for Postgres and the containerised test runs: Docker
  Desktop, or another runtime that provides `docker compose`.
- **Git**, which the Xcode command line tools include (`xcode-select --install`).

Nothing in the build, test or run path needs .NET. Installed extensions run under Deno,
which `bun install` brings ([extensions](extensions.md)); a container needs a glibc
image such as `oven/bun:1-slim`, not Alpine.

```bash
git clone https://github.com/kineco-au/crombolo-cms.git
cd crombolo-cms
bun install
bun run fork:checkout         # the fork of Umbraco's client, at vendor/umbraco-client
bun run vendor:backoffice     # builds the back office into packages/backoffice-dist/dist
bun run editors:table         # after a new client: the editors table the CLI's data type presets read
bun run generate:types        # contract types into packages/contracts/generated/
bun run check                 # format, lint, typecheck and the SQL rule
bun run hooks:install         # pre-commit: format and lint; pre-push: the same gate
```

On Linux the steps are the same, with Bun, Node and Docker from your distribution's
packages or their own installers.

[`docs/backoffice-hosting.md`](backoffice-hosting.md) says why the back
office is assembled rather than used from npm as it is.

### Set up on Windows

Work in **WSL2**, Windows' own Linux, with the checkout inside it. To the repository it
is then Linux, so the macOS steps hold as written, and Docker's mounts of the checkout
are fast and see changes. Running the suite natively on Windows is not supported yet
(story 333).

1. **WSL2 and a distribution:** in PowerShell as an administrator, `wsl --install`, which
   installs Ubuntu by default, then restart and open **Ubuntu** from the Start menu.
2. **Docker Desktop** for Windows, with the WSL 2 back end, and under Settings →
   Resources → WSL integration, your distribution switched on. `docker compose version`
   then works in the Ubuntu shell.
3. **Inside Ubuntu,** the tools the macOS section lists, from Linux installers:
   - `curl -fsSL https://bun.sh/install | bash` for Bun;
   - Node 24 and npm 11, from NodeSource or `nvm install 24`;
   - `sudo apt install git`.
4. **Clone into the Linux file system,** your home directory, not `/mnt/c/…`: a checkout
   on a Windows drive is many times slower through Docker, and its changes are not seen.
   Then run the macOS section's commands from the Ubuntu shell.
5. **Your editor:** VS Code's WSL extension opens the folder as it is (`code .` from the
   Ubuntu shell); other editors reach it at `\\wsl$\Ubuntu\home\<you>\crombolo-cms`.

Every checkout uses LF line endings, Windows included (`.gitattributes`). The pre-push
hook, run from Git for Windows on a checkout outside WSL2, runs its gate in the SQLite
test container instead of on the host; push with `--no-verify` to skip it.

What does not work on Windows yet:

- the test suite natively, outside WSL2 (story 333); `bun run check` does run natively,
  and CI checks it on Windows;
- a checkout on a Windows drive used through Docker, which is too slow, and file
  watching through its mount, so a running CMS does not reload on a change.

### Run it from source

```bash
bun run start:local           # the reference site in apps/site, on SQLite, port 8080
bun run docker:up             # or Postgres and one node in containers, on the same port
bun run docker:down           # stop them; docker:reset also discards the database
bun run docker:clean          # after test runs: stopped test containers and unused anonymous volumes
bun run db:up                 # or just Postgres, on localhost:5433, for a host run
```

`start:local` runs the working tree, so a change to crombolo's own code shows at
once; it prints the credentials, as `crombolo start` does in a site. Only one of
`start:local` and `docker:up` can run at a time, since both use port 8080; set
`PORT` to run on another. With `db:up`, point a host run at Postgres with
`CROMBOLO_DB=postgres` and `CROMBOLO_POSTGRES_URL`.

### The sites in this repository

`sites/` holds the sites this repository builds: `starter`, `demo/crombolo`,
`demo/harbourstone`, `demo/harbourstone-next`, `demo/harbourstone-spa`
and `demo/plain-signal`. Each is a real
site, and the templates `init` offers are made from them. `demo/harbourstone-spa`
builds its app and serves it on `:3001` beside the CMS.

```bash
bun run site                            # the list: the sites, then the CLI's templates
bun run site demo/harbourstone          # run a copy in .scaffolds/, on localhost (--docker for the stack)
bun run site demo/harbourstone --fresh  # start that copy again from the site
```

The copy runs on SQLite whatever the environment says, against the working tree
rather than the published packages, so it shows changes not yet released. To get
one of these sites as a site of your own instead, use its template with `init`
([Getting started](../README.md#getting-started)). [`docs/configuration.md`](configuration.md)
has the layout of a site, how templates are distributed and the safety rules.

### Running the tests

```bash
bun run check                 # Biome, tsc and the no-hand-written-SQL rule
bun run docker:test:sqlite    # the suite in a container, sharded
bun run docker:test:all       # both databases: the real gate
```

The pre-commit hook runs Biome's format and lint over the staged files, so a commit
CI's format job would refuse is refused first, even when the push skips its hook.
The pre-push hook runs the host gate (contract types, `check`, then the SQLite
suite), so a push that would fail CI's first jobs fails locally instead.
[`docs/testing.md`](testing.md) has the layers, the containers, the
browser suite and the pipeline. The accessibility sweep (`@axe-core/playwright`,
`bun run docker:test:accessibility`) is run on demand, once per major release.

### Route tables

The remote protocol's routes and the back office's own (`/crombolo/api/…`) are declared
tables (`packages/server/src/route-table.ts`, story 543): each route names its method, its
path and, when it writes, its class, `content` or `allowed`, and a small dispatcher matches
them in order. A locked site (`CROMBOLO_CONTENT=locked`) refuses a `content` write before
its handler runs. The Management API's write operations are classified by operation id in
`locked-writes.ts`. A new route or a contract update with a write nobody classified fails
`tests/locked-writes.test.ts`. What each class covers is in
[`docs/configuration.md`](configuration.md), "What a locked site takes".

### Calls from the back office

A screen in `packages/backoffice-host/plugin` calls the server through `api.js`, never `fetch` itself:
`callerOf('releases')` calls `<back office>/crombolo/api/releases…`, and `callerAt` any other address, such as one
from `managementUrl`. The page's `<base>` is read there alone, by `base()`.

- A refused call is thrown, an `Error` with `status` and `body`. Its words are the refusal's `detail`, `message`,
  `title` or `error`, the first it has, else the caller's `otherwise`. A screen that shows a refusal in place
  asks through `settled` or `answered`. A call that got no answer throws what `fetch` threw, with no `status`.
- A refusal is thrown without *Accept "…" to go ahead*, which is for the command line. A reason the server keeps comes in an answer
  that is no refusal: say it through `forScreen` (`screen-words.js`).
- The tab's workspace is sent only by a caller made with `{ workspace: true }`; without it a call is Main's.
- A write a workspace can hold, or a workflow may cover, goes through `coveredFetch`, given as `send`: in Main it asks for a
  workspace first. A screen of the plugin's own that such a write is made from reads `howMainStands()` (`main-read-only.js`), and is
  read only in Main, with `editButton` (`main-own-screens.js`).

`tests/backoffice-api.test.ts` lists the few files that use `fetch` themselves, each with why, and fails for any other.

### Actions, Routes and Middleware

The three rows of Components whose modules are server code share their screens (story 812): the tree in
`module-tree.js`, the editor in `module-editor.js` and the list's frame in `module-overview.js`, each a class the
row's own file extends with a `row` saying what differs. A fix to all three goes in the shared file.

### Trees, token lists and shop pickers

Screens that are nearly the same share what they repeat (story 813), and each keeps its own file and tag:

- **A tree of the back office's own** extends `CromboloTreeElement` (`tree-parts.js`): which rows are open, a row with
  its menu, the form that asks a name, sending a change and reading again. Forms (`definition-tree.js`) and Actions,
  Routes and Middleware (`module-tree.js`) extend it; the four rows of types do through `types-tree.js`.
- **Command-line tokens,** a person's own and another's, draw and revoke through `cli-tokens-table.js`.
- **The shop's pickers** extend `commerce/shop-asked.js`, which asks the shop, asks a busy one again and says why it
  can't be asked.

### Generated files

After a change to a command, a setting, a guide, a template, the supported API or the vendored
back office, run:

```bash
bun run generate           # bring every generated file up to date, naming each one it changed
bun run generate --check   # write nothing; exit 1 naming each one out of date
```

It takes about two seconds and runs these in order, each of which still runs alone, with
`--check` too:

| Command | Writes | Held by |
|---|---|---|
| `editors:table` | `packages/schema/src/editors.gen.ts` | `tests/editors-table.test.ts` |
| `localizations:build` | `packages/backoffice-host/plugin/localizations/` | `tests/generate.test.ts` |
| `api:snapshot` | `docs/api/surface.json` | `tests/api-surface.test.ts` |
| `cli:spec` | `docs/cli/clispec.json`, `docs/cli/commands.md` | `tests/cli-spec.test.ts` |
| `docs:config` | the settings tables in `docs/configuration.md` | `tests/settings-list.test.ts` |
| `build:template` | the demo's Documentation and Walkthroughs pages, and its list of templates | `tests/docs-site.test.ts` |

- **A change to the API is listed in full:** each name added (`+`), removed (`-`) or marked (`~`).
  It is what extensions and sites rely on, so be sure it is meant ([api](api.md)).
- **One that fails stops it.** It is named with its error, and nothing after it runs.
- **`--check` cannot write:** each script works out its files' text, and only `generateStep`
  (`scripts/generated.ts`) writes them, which with `--check` compares instead. It is not part of
  `bun run check`.
- **A leftover `packages/cli/oclif.manifest.json` is removed:** it would be read in place of the commands.

Two are left out. `db:types` needs a Postgres database: run it after a migration. `generate:types`
writes to `packages/contracts/generated/`, which is not committed: run it when the API contracts change.

### The guides in the Crombolo demo

The guides and walkthroughs are Markdown in `sites/crombolo-demo/docs/`. `bun run build:template`
writes them, and a page for each template, as content below the demo's Documentation and
Walkthroughs pages. Edit the Markdown, never the generated pages; a new guide is added to
`GUIDE_STAGES` in `scripts/docs-site.ts`, which says where it is listed.

A walkthrough is one file in `docs/walkthroughs`: each `##` is a stage, each `###` a step, with a
sentence, its commands or both, and the quoted line beginning "You'll see" is what to expect. `start` names the walkthrough that sets up the
site it needs, or one that builds on that site (story 688), and the build refuses one whose chain
sets up none. `way` says how it is done, `command-line` or `back-office`, and the Walkthroughs page
has a group for each, *For developers* and *In the back office*, listing under the site its chain
starts from (story 737). Two that reach the same result, one each way, name each other with `pair`,
and each page links to the other. Each is followed by a test
([`docs/testing.md`](testing.md#the-walkthroughs)).

A walkthrough's Spanish is a file of the same name in `docs/walkthroughs/es`, with a `title`, a
`summary` and, where the English has one, a `choice`; everything else in the front matter is the
English file's. Commands, code, output and the back office's labels stay in English. The build
refuses a walkthrough with no Spanish, or whose Spanish has other stages, steps, code, links or
inline code: change both together.

A guide may have its Spanish the same way, in `docs/guides/es`, with other headings, code or links
refused; one without is in English on the Spanish site, under the Spanish title `DOCS_IN_SPANISH`
gives it. The forms guide has one (story 753).

They are for the live site. `leaveOut` in the demo's `site.json` names what `demo/crombolo` ships
without, and the Documentation page lists only the sections that are there. Nothing written by hand
may link to a page left out: `tests/sites.test.ts` checks it.

### Publishing the site about Crombolo

The site about Crombolo is `sites/crombolo-demo`, run on the hosted platform as an ordinary
tenant, so a release republishes its content the way a customer's CI would:

```bash
bun run brochureware:publish --dry-run    # what it would send, and where
bun run brochureware:publish              # upload, publish, wait
```

What is sent is a bundle built from the site's files as it runs, never its local database
([`docs/bundles.md`](bundles.md#the-site-about-crombolo)). Addresses the earlier product site had,
under `/docs` and `/developers`, open the same pages here (story 614).
The `brochureware` job in `.github/workflows/release.yml` runs it after the
registry publish, to preview, when the repository variable `BROCHUREWARE_PUBLISH`
is `enabled`; production is promoted by hand.

### When a security flaw is reported

[`SECURITY.md`](../SECURITY.md) sends reports to GitHub's private reporting: **Security → Advisories**
on the repository. Until the advisory is published, nothing said there is public.

1. **Answer within 7 days,** then at least every 14 until it is settled. Before time away, ask
   somebody else with access to look.
2. **Confirm it** on a new site, on SQLite and on Postgres. If it is not a flaw, say why and close it.
   If it is in what the back office takes from Umbraco, report it to Umbraco privately too.
3. **Accept it as a draft advisory:** which packages and versions, how severe, and what it lets
   someone do. Ask GitHub for a CVE number there.
4. **Fix it in the advisory's temporary private fork,** with a test that fails without the fix. CI
   does not run in that fork, so run the full suites locally.
5. **Release at once.** Publishing the fix makes it public, so have the release notes ready first, opening
   with a **Security** section. It ships as a new release: until 1.0 no earlier one is fixed. The
   commit and the notes stay off the repository until you are ready to publish.
6. **Publish the advisory** once the packages are on npm, naming the fixed version, and the finder if
   they said they would like it.

---

## Documentation

Design documents, in reading order; planned work is in the stories:

| | |
| --- | --- |
| [overview](overview.md) | what this is, the decisions behind it, and the non-goals |
| [architecture](architecture.md) | repo layout, dependency rules, server composition, the toolchain |
| [data-model](data-model.md) | the relational model, the site's and bundles' own tables, and why a node behind the schema may not write |
| [api-contract](api-contract.md) | the vendored contract, and how a handler is held to it |
| [backoffice-hosting](backoffice-hosting.md) | vendoring the SPA, the shells, the auth wire contract, de-branding |
| [rendering](rendering.md) | TSX templates and the JSX runtime, the published cache and how fresh each node is, views, hostnames, cultures |
| [actions](actions.md) | server actions: writing one, changing it in a workspace, `interceptable` and the scratch store, and trying one |
| [features](features.md) | what is implemented, and what is out of scope |
| [roadmap](roadmap.md) | where this is going, the risks, and what diverges from Umbraco on purpose |
| [stories](stories/README.md) | every piece of work, built and planned, by epic and state |
| [proposals](proposals/README.md) | ideas not yet decided on, with their design, alternatives and cost |
| [performance](performance.md) | the published cache as a site grows: what a change drops, the measured workloads and budgets, and when another topology is right |
| [testing](testing.md) | the test layers, the containers, the browser suite |
| [schema-as-code](schema-as-code.md) | definitions in TypeScript, converting an older site, sync, retirement, coherence across nodes |
| [permissions](permissions.md) | every area, level and permission a group grants, and what each change asks, directly and at a publish |
| [workspaces](workspaces.md) | work apart from Main: pages, types, components, stylesheets and scripts in a workspace, how it is stored, published and brought up to Main |
| [places](places.md) | where an item is after each operation, after a revert, and after two that meet on it, each with the test that holds it |
| [changes](changes.md) | every change recorded: publishes, direct edits and reverts, each file's versions, and putting one back |
| [environments](environments.md) | a property's value per environment: which copy a site is, the schema's list, editing, and moving them |
| [packaging-and-upgrades](packaging-and-upgrades.md) | environments, the upgrade process, releasing to npm; what each release changed, and what to do on upgrading, in [release-notes](release-notes.md), with the details of one upgrade in [upgrading-0.118](upgrading-0.118.md) |
| [schema-at-runtime](schema-at-runtime.md) | the shared schema store, and importing at runtime |
| [content-transfer](content-transfer.md) | the bundle format, and moving content between environments; imports compare three ways against what was last applied |
| [configuration](configuration.md) | every environment variable, and every script; the variable tables are generated from `packages/server/src/settings.ts` by `bun run generate` |
| [logging](logging.md) | the log files and what each line holds, the console as text or as JSON lines for a log collector, and why a container wants JSON |
| [operations](operations.md) | media storage, redirects, git, security, members; running a cluster: a worker for the jobs, health during upgrades, pausing editing, the commands as functions; the backoffice's health checks and troubleshooting in [diagnostics](diagnostics.md); [webhooks](webhooks.md) |
| [remote-protocol](remote-protocol.md) | a site as a remote: device sign-in for the command line, pulls and pushes of whole-site files, and the conformance suite |
| [mcp](mcp.md) | a person's own agent on the site: `crombolo mcp` on stdio, the `/crombolo/mcp` endpoint and its OAuth sign-in, the sets of tools and their hints |
| [next-integration](next-integration.md) | what `@crombolo/next-integration` offers a Next.js front end: reads, caching, preview, members, middleware, components and images |
| [api](api.md) | the supported API: the entry points of `@crombolo/crombolo`, the compatibility promise, and how a snapshot and an import boundary hold it |
| [cli](cli/commands.md) | the command line's spec: every command, its arguments, flags, outputs, errors and exit codes, with [clispec.json](cli/clispec.json) for a machine; generated from the commands by `bun run generate`, and a test fails when it is stale |
| [bundles](bundles.md) | site packages, which move a site and are applied with `crombolo site`, and extensions, installed as npm dependencies with `crombolo bundle` instead of App_Plugins; bundles with a server half; and a site's [content files](bundles.md#content-files) under `content/`: the format, the shorthand per editor, and `crombolo site apply` |
| [extension threat model](extension-threat-model.md) | what an installed extension could reach, what stops it, and the stories that confine it (306–313) |
| [extensions](extensions.md) | each installed extension in a Deno process of its own: what it may read and reach, the channel, its tables, failures |
| [comments](comments.md) | comments on a page: threads, mentions, who may write them and when they go |
| [translation](translation.md) | pages and dictionary items sent for translation: what is behind, the files, a translation service and its connector, and the review |
| [forms](forms.md) | form building in core: the definition file, entries, workflows, and the e-mail port; approval before publishing, as graphs of stages, in [workflows](workflows.md) |
| [audit-log](audit-log.md) | who did what, when and from where: what writes an entry, the Info tab and the dashboard, retention |
| [analytics](analytics.md) | a site's analytics tool: its package, the setup in Settings, the script a page loads once the visitor agrees, the figures beside each page and in Insights, and the provider a site's own tool implements |
| [commerce](commerce.md) | selling through a commerce platform: the connector a site names, the bound on every call, the conformance checks and the sample platform |
| [search](search.md) | backoffice and site search: the indexes on both dialects, the queue that keeps them current, who sees a result |
| [seo](seo.md) | search & sharing in core: the `seoFields` type, `<SeoHead>`, sitemap, robots, the not-found page |
| [adding-a-page](adding-a-page.md) | a walkthrough: the content type, its component (with an async example), the content, shipping it |
| [building-a-site-from-the-cli](building-a-site-from-the-cli.md) | the record of the walk that shaped stories 250 to 256, and the gaps still open; the guide to follow is [Your first site](../sites/crombolo-demo/docs/walkthroughs/your-first-site.md), and the walkthroughs after it |
| [writing-components](writing-components.md) | the component cookbook: props, lists, styles and SVG, forms and ids, async, context, layouts, interactive parts |
| [brand](brand.md) | the mark, the logo files and the palette taken from them |

---

## Structure

```
crombolo/
├── docs/                          # the detail: design documents, configuration, operations
│   ├── stories/                   # the work, by state: backlog, ready, in progress, completed
│   └── brand/                     # PNG exports of the mark and the full logo, for use outside the product
├── packages/
│   ├── crombolo/                  # the supported API (docs/api.md): `.` for a site, `./bundle` for a bundle's
│   │                              #    author, `./host` for whoever runs sites, `./branding`, the JSX runtime,
│   │                              #    and a `crombolo` bin that delegates to cli/. Every other package is
│   │                              #    internal unless docs/api.md names it, and says so in its README
│   ├── cli/                       # the command line on oclif, one class per command in src/commands/; `crombolo schema`
│   │                              #    describes it (clispec); templates/ holds `basic` and `next`, the sites staged in at pack time
│   ├── server/                    # the composition roots: core.ts, what every node is built on, with createServer for
│   │                              #    the site and createWorker for a node that runs only the jobs (story 223);
│   │                              #    config, ports, adapters, the schema store, git, background jobs, oEmbed, the event
│   │                              #    hubs, member sign-in and public access, the media store seam (file system, S3,
│   │                              #    Azure), imaging and the bundle installer
│   ├── extension/                 # the extension SDK (story 311): what an extension's server half is written
│   │                              #    against, and the runner and channel it uses in its own Deno process
│   ├── core/                      # domain primitives — problem details, notifications, paging
│   ├── contracts/                 # OpenApi.json (vendored from Umbraco release-18.2.0, never edited; src/overrides.ts) + types
│   ├── data/                      # dialect seam, drivers, Kysely query layer, migrations, repositories, bundle tables
│   │                              #    `./store` is all but the migrations, for a workspace's process (story 822), as are
│   │                              #    `./reading` of schema/ and `./site` of server/, which a site's components load
│   ├── content/                   # every page and media write and its rules, whoever starts it (docs/architecture.md)
│   ├── auth/                      # OAuth2 + PKCE, reference tokens, cookie redaction
│   ├── api-management/            # contract-first router, authorization, ports, handlers; `./domain` is all but the
│   │                              #    router and handlers, for code that runs without the API
│   ├── api-delivery/              # Umbraco's Delivery API over the published cache (docs/delivery-api.md)
│   ├── common/                    # the contracts outside code uses: Result, middleware (story 210); built to JS
│   ├── delivery-client/           # a typed client for the Delivery API, for apps; built to JavaScript
│   ├── next-integration/          # the Next.js front end (story 208); built to JavaScript too
│   ├── backoffice-host/           # SPA shells, import map, static serving, graphics, bundle manifest and discovery;
│   │                              #    plugin/ = the Upgrades and imports dashboard, the Extensions views, the banner,
│   │                              #    the template editor's TSX scaffold and layout;
│   │                              #    plugin/seo/ = Settings → SEO & sharing, the not-found page and the page preview
│   │                              #    plugin/branding/ = theme, logos and the overrides that de-Umbraco the client,
│   │                              #    exported as data by src/branding.ts for consumers that draw the brand;
│   │                              #    plugin/localizations/ is generated by `localizations:build`
│   │                              #    `./registry` is the bundle discovery and paths alone, for the worker
│   ├── schema/                    # schema-as-code: the model, the reader and writer of definitions in TypeScript, validator, sync, export, generate, check/fix/upgrade
│   ├── transfer/                  # content transfer: the bundle format, canonical writer, reader, exporter
│   ├── mcp/                       # the site's commands as MCP tools, the sets and hints, and the server over stdio
│   │                              #    and HTTP (docs/mcp.md); loads neither the CLI nor the server, which both use it
│   ├── remote-conformance/        # opt-in: checks a server against the remote protocol (docs/remote-protocol.md)
│   ├── commerce-sample/           # opt-in: a commerce platform held in memory, for tests and trying a shop out (docs/commerce.md)
│   ├── shopify/                   # opt-in: Shopify as a commerce platform; test/recorded/ holds its answers for the suite to replay
│   ├── deepl/                     # opt-in: DeepL as a translation service (docs/translation.md); tested against a stand-in
│   ├── google-analytics/          # opt-in: Google Analytics as the site's analytics tool (docs/analytics.md); tested against a stand-in
│   ├── plausible/                 # opt-in: Plausible as the site's analytics tool (docs/analytics.md); tested against a stand-in
│   ├── translation-sample/        # opt-in: a translation service that marks each text, for tests and trying one out
│   ├── typesense/                 # opt-in: site search by a Typesense server (docs/search.md); test/checks.ts runs against a stand-in and the real one
│   ├── entra/                     # opt-in bundle: an Entra sign-in's settings edited in the back office (story 033)
│   ├── simple-redirects/          # opt-in bundle: manage redirects in Settings; the reference example
│   │                              #    of a bundle with a server half (docs/bundles.md): its server half in
│   │                              #    src/server/, its screen in src/backoffice/ (story 320)
│   ├── backoffice-dist/           # the built Umbraco backoffice; dist/ is generated, upstream-static/ is committed
│   └── render/                    # the JSX→HTML runtime behind TSX templates, published cache (one view per culture),
│                                  #    URL and hostname routing, language fallback, the dictionary,
│                                  #    value converters (pickers, links, blocks, media and crops), <SeoHead> and the sitemap;
│                                  #    each tag's attributes typed from @types/react, a type-only dependency
├── apps/site/                     # the reference site: crombolo.config.ts, server.ts, components/, schema/
├── sites/                         # the sites this repository builds (listed under "The sites in this repository");
│                                  #    private workspaces run from a copy, shipped as templates only on opt-in
├── scripts/                       # vendoring, module-graph check, coverage, versioning and publishing
├── .github/workflows/             # ci.yml on every push to main; release.yml on a v* tag; bench-large.yml weekly at 100,000 pages
├── .githooks/                     # pre-commit: format and lint; pre-push: the host gate; wired by `bun run hooks:install`
├── docker/                        # Dockerfile.cms and .browser, the entrypoint, the Postgres init script; image/, the published image (story 087)
├── compose.yaml                   # Postgres, one CMS node, and three test services behind a profile
├── LICENSE, NOTICE                # Apache 2.0, and the attribution for everything redistributed with it
└── tests/                         # the suite; tests/support/ holds the dialect harness and signed-in server
```

A site is three files plus its views and its schema: `crombolo.config.ts`, a
three-line `server.ts`, `components/` (templates and their types), and `schema/`. Everything else — the composition root, the
migrations, the backoffice — arrives with `bun add @crombolo/crombolo`. `apps/site` is
exactly that shape and nothing more; `crombolo init` scaffolds the same.

---

### Content commands

What the commands that make, change and publish content do is in `packages/server/src/content-commands/`
(`@crombolo/server/content-commands`), so a site's own folder and a hosted site run the same code (story `831`).
`packages/cli` keeps the flags, reads the files named, asks before deleting, and says what was done.

- **An operation takes** a `ContentAsked` and plain input: who asks, the workspace named or none for Main, and the site
  to run on. `askedHere` (`packages/cli/src/support/asked.ts`) makes one for the command line in a site's folder, and
  `packages/server/src/remote-content.ts` one for a request.
- **A command calls neither.** `contentSite` (`packages/cli/src/support/content-site.ts`) gives it every operation, of
  the folder or of the hosted site `--profile` names, with each one's request, its capability, and whether it may be
  sent again. A new operation goes in both of its tables, in `remote-content.ts` and in
  [the remote protocol](remote-protocol.md), "Changing content".
- **It answers within start folders** (`reach.ts`): a page, media item or Library item the person may not open is not
  found, and never named.
- **A workspace is opened by a change that passes** (`placeOf` in `asked.ts`), never by a dry run.
- **What makes something takes a `key`** (`made.ts`), so a request sent twice makes one.
- **It answers plain data** and prints nothing. A command picks its `-o json` answer from it.
- **It refuses with a `CommandRefusal`,** in the words the command gives. `cliRefusal` adds the hint naming a flag and
  the exit code. One refused part-way carries what was done before it in `done`, which `saying` tells first.
- **One reference, two kinds:** `library:/…`, or the key of a Library item, is the Library's; anything else is a page.
  The operation decides, so a command calls one operation for both. With a workspace, both are read as it has them.

| File | Commands |
| --- | --- |
| `content.ts` | `content new`, `update` |
| `tree.ts` | `content move`, `copy`, `sort`, `delete`; `media move`, `delete` |
| `publish.ts` | `content publish`, `unpublish`, `bring-back` |
| `library-items.ts` | the same, on a Library item |
| `blocks.ts`, `menus.ts`, `blueprints.ts` | `content block`, `content menu`, `content blueprint` |
| `dictionary.ts` | `dictionary` |
| `check.ts`, `recycle-bin.ts` | `content check`, `recycle-bin empty` |

`content publish` and `unpublish` bring a page back or take it down in the workspace (story `1120`).

### Loaded when first needed

What few sites use is loaded by the first request that needs it, and kept from then on, so a server that has
started does not hold it (story `821`). `laterPart` (`packages/server/src/later-part.ts`) does it for three:

| Part | Loaded by |
| --- | --- |
| the assistant's tools, `@crombolo/mcp` and the MCP SDK | a signed-in agent's first request |
| the checks of a Sigstore signature, `sigstore.ts` | the first package signed in CI; one signed with a key never needs them |
| Tailwind's compiler | the first stylesheet or class list, so at the start of every site that has not turned it off |

- **Import their types only,** or everything that starts loads them again: `tests/later-parts.test.ts` starts a
  server and looks.
- **One that cannot be loaded** fails the request that needed it: `503` from the assistant's endpoint and the
  editor's class list, `unchecked` from a signature, which every policy refuses, and the last good stylesheet
  stays. The log says why, and the next request tries again.
- **After an upgrade under a running server,** the release on disk is not the one running. A part not loaded yet is
  then refused, saying the server needs a restart, rather than mixed with the old one's code. One loaded before goes
  on working.

Telemetry's exporters, the S3 and Azure media stores and the Git routes are plain dynamic imports.

## Relationship to Umbraco

Crombolo is its own CMS: its own server, data layer, schema-as-code, upgrade
process, content transfer and rendering. Two things come from Umbraco, both
MIT-licensed and neither .NET-specific:

- **the backoffice**, a standalone Lit SPA published to npm as
  `@umbraco-cms/backoffice`, built from Crombolo's fork of its 18.2.0 client (story 235)
- **the Management API contract** that SPA speaks, a committed OpenAPI document
  from `release-18.2.0`, which the server here implements

That is the extent of it. Crombolo does not run Umbraco packages or plugins, does
not render Razor, and does not open an Umbraco database, so it is not a drop-in
replacement for an Umbraco install.

For contributors: `Umbraco.Web.UI.Client/mocks/` in the Umbraco repository is an
MSW mock server covering ~45 endpoint groups — the best reference for exact
response shapes when the OpenAPI schema is ambiguous.

---

## Licence

crombolo is under the Apache License 2.0 — see `LICENSE` and `NOTICE` (story 480).
`@crombolo/backoffice-dist`, the built Umbraco backoffice, stays under the MIT License, as
the Umbraco code it is made of is. Versions published before 2026-12-02 were MIT, and stay so.

Umbraco CMS is MIT licensed. Three things here are redistributed rather than
merely depended on, and `NOTICE` covers all three:

- `packages/backoffice-dist/dist/` is built from the MIT-licensed
  `@umbraco-cms/backoffice` npm package, and bundles the browser packages the
  client needs — monaco, tiptap, lit, rxjs and the rest, all permissively
  licensed
- `packages/backoffice-dist/upstream-static/` holds three CSS files copied
  unmodified from the Umbraco CMS repository
- `packages/contracts/OpenApi.json` is the Umbraco Management API document, copied
  unmodified from `release-18.2.0`

`NOTICE` ships inside every published package, because `@crombolo/crombolo` is what a site
installs and what a downstream redistributor reads. `tests/packaging.test.ts`
asserts that each manifest lists it, since npm adds `LICENSE` automatically but
not `NOTICE`.

**No Umbraco trademark is redistributed.** MIT grants copyright permission and
says nothing about trademarks, so the Umbraco wordmark, the "U" roundel favicon
and the installer illustration are deliberately not in this repository.
`BRANDED_ASSETS` in `@crombolo/backoffice-host` serves crombolo's own marks at
those paths instead, and `tests/backoffice-host.test.ts` asserts that none of the
three resolves to a vendored file.

crombolo is an independent project. It is not affiliated with, endorsed by, or
sponsored by Umbraco A/S, which owns the Umbraco trademark.

The enterprise distribution — the container topology and the operations tooling
around it — is a separate, proprietary repository. It consumes these packages;
nothing in it is required to run crombolo.
