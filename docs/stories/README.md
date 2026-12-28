# Crombolo — stories

Every piece of work on the CMS, built and planned, as one story per
deliverable. The docs one level up describe what exists and why — read
[`../overview.md`](../overview.md) and [`../architecture.md`](../architecture.md)
first — and point here by story number for anything still to come. Where the
project is heading, its risks and its deliberate divergences from Umbraco are in
[`../roadmap.md`](../roadmap.md).

## How this directory works

| Directory | State |
|---|---|
| `01_on_hold/` | Paused, started or not: set aside for now, with no successor. May be picked up again |
| `02_backlog/` | Not started, and blocked by a dependency that has not shipped |
| `03_ready/` | Not started, and every dependency has shipped |
| `04_in_progress/` | Being worked — one story, or one related group |
| `05_completed/` | Shipped, tested, green on both dialects |
| `06_abandoned/` | Will not be built — superseded or dropped; kept for the analysis |

The numeric prefixes keep the directories in lifecycle order; a directory exists
only while it holds a story. **The backlog/ready split is mechanical:** a story
is ready when every entry in its `**Depends on:**` line is in `05_completed/`.
Completing a story promotes whatever it unblocked. Stories refer to each other
**by number, not by link** — they move between directories, and the tables below
are the one place tracking where each lives. The tables list the stories not yet done;
a story's row moves to [`completed.md`](completed.md), under the same epic, when the
story moves to `05_completed/`.

Each story has the same shape: a header line with its epic, priority
(`must`, `should`, `could`), size (`S`, `M`, `L`) and the release it is planned
for, if any; its dependencies; the
story itself; context; acceptance criteria as a checklist; and, once built,
what was built. A story is done when it works in the actual Umbraco backoffice,
never when an endpoint merely returns 200, and it is green against SQLite and
Postgres both.

Numbers are allocated in tens per epic, so an epic can grow without
renumbering.

**Restructured 2026-10-14.** The stories were cut from what used to be the
phases and work packages of `roadmap.md`, and from the not-yet-built sections
of the other docs. The old labels map as follows: Phases 0–4 are `001`–`005`;
5a, 5b and 5c.1–5c.4 are `010`–`015`; WP-6.1 to 6.7 are `020`–`026` and
WP-6.11 is `027`; WP-6.8 is `030` (built) and `031`; WP-6.9 is `040`–`048`;
WP-6.12 is `070`–`072`; WP-6.13 is `060`–`061`; WP-6.14 is
`062`; Phase 7 is `080`–`086`; `087` was added to it later.

## Release 1.0

Planned on 2026-12-16. 1.0 holds the last three features, analytics, search through Typesense and
translation through a service, and whatever would break a site if it came later or would make the
promise untrue. A story in it says `**Release:** 1.0` in its header. Anything else waits,
as it should be possible to add without breaking a site.

| Order | Story | Why here |
|---|---|---|
| 1 | `277` — The back office on Umbraco 19 | Done |
| 2 | `600` — Translation through a service | Done |
| 2a | `581` — Media that varies by language | Changes shapes 1.0 promises, so before `618`. Design approved; in 0.113.0 |
| 2b | `642` — Shared is named Main | Done |
| 2c | `643` — An MCP server for a person's own agent | Done |
| 2d | `644`–`646` — Server actions with the components | Done |
| 2e | `650` — One set of permissions, directly and at a merge | Done |
| 2f | `664`–`684` — Approvals per workspace | Workflows were not ready for 1.0; changes how every covered change reaches Main |
| 3 | `596` — Site search through Typesense | Done |
| 4 | `602` — Analytics, Plausible first, then `625` and `626` | A feature of 1.0; `602` ships in 0.106, ahead of it |
| 5 | `275` — Crombolo's own screens are accessible | Done |
| 6 | `618` — What 1.0 promises | What the rest is held to |
| 7 | `619` — What is left from before 1.0 is removed | The last chance before 2.0 for the database |
| 8 | `620` — Later releases read what 1.0 wrote | Once what 1.0 writes has settled |
| 9 | `636` — Servers on an older release step aside during an upgrade | Done, built ahead of `618` |
| 10 | `622` — Security tested before 1.0 | Tests what will ship; book the tester early |
| 11 | `624` — Release 1.0 | The candidate stands, then ships |

At any time beside those: `617` (the site about Crombolo goes live), `621` (a way to report a security
flaw), `613` (walkthroughs) and `623` (a second `api` node is noticed), the last two done.

## Stories

### Epic A — Foundations

Every story in this epic is done: see [`completed.md`](completed.md).

### Epic B — Packaging and upgrades

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `227` | A site's bundle carries its server actions | should | S | abandoned | superseded by 644 |
| `589` | A site started on a host in one click | could | M | ready | 087 |
| `618` | What 1.0 promises | must | M | ready | — |
| `619` | What is left from before 1.0 is removed | must | M | ready | 650, 663, 669, 675, 692 |
| `620` | Later releases read what 1.0 wrote | must | M | backlog | 277, 618, 619 |
| `624` | Release 1.0 | must | M | backlog | 275, 277, 581, 596, 600, 602, 613, 617, 618, 619, 620, 621, 622, 623, 625, 626, 636, 642, 643, 644, 645, 646, 650, 663, 664, 665, 666, 667, 668, 669, 670, 671, 672, 673, 674, 675, 676, 677, 682, 684 |
| `941` | A release is tried by others before it is out (0.117.0) | must | M | ready | — |
| `954` | A lived-in site is upgraded (0.117.0) | must | M | ready | 940 |
| `966` | An upgrade that stops leaves the servers right (0.117.0) | must | M | ready | — |

### Epic C — The backoffice, end to end

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `272` | Shared Library elements inside block editors | should | L | ready | 027, 277, 345 |
| `274` | Who else is editing a page | could | L | ready | 172 |
| `826` | The preview follows as you type | should | L | ready | 582 |

### Epic D — Members and identity

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `590` | SAML sign-in and SCIM provisioning | could | L | ready | 031 |
| `754` | An action signs a member in | should | M | ready | 733 |
| `987` | A user group arrives with the places it works in (0.117.0) | should | S | ready | — |

### Epic E — Cross-cutting

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `333` | How far Windows is from running the suite | could | S | ready | — |
| `587` | A/B tests and segments for visitors | could | L | ready | 263 |
| `631` | Matomo | should | S | ready | 602 |
| `363` | Crombolo development tried on a Windows machine | could | S | on hold (needs a Windows 11 machine) | 334 |
| `373` | TypeScript 7.1 | could | S | backlog (waits for TypeScript 7.1's stable release) | — |
| `886` | Webhooks hear what they miss today | should | L | ready | — |

### Epic F — Headless

What a single-page app or any other front end built apart from the site needs
around the read API. `051` comes first: until the API answers cross-origin
requests, only server-side and build-time front ends can call it.

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `217` | Pages only an app renders | could | S | ready | 208 |
| `584` | A GraphQL API for reading content | could | L | ready | — |
| `706` | A headless site filters and sorts pages by their own properties | should | M | backlog | — |

### Epic G — Trusting and extending bundles

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `061` | Reviewed publishers | could | M | ready | 060 |
| `188` | File storage for server bundles | should | M | ready | 063, 246 |
| `586` | An assistant for editors, as an extension | could | L | ready | 178, 179 |
| `828` | A host says a line about each extension | could | M | abandoned | dropped: the host shows it in a list of its own |
| `916` | An extension reaches the Library | could | M | ready | 906 |

### Epic H — Importing a site

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `073` | Import a WordPress site | should | L | on hold | 141, 142 |

### Epic I — Hardening

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `605` | A change names its media without carrying it | should | M | ready | 381, 604 |
| `082` | Version cleanup at scale | could | S | ready | — |
| `084` | Problem-details parity | should | M | ready | — |
| `303` | A bundle's code lands only in code folders | could | S | abandoned | superseded by 306, 312 |
| `307` | An extension writes none of the site's code | must | S | abandoned | merged into 306, 312 |
| `315` | A typed SDK for extensions | could | L | ready | 308 |
| `331` | An extension intercepts the paths it names | could | L | ready | 311, 327 |
| `622` | Security tested before 1.0 | must | L | ready | 277, 581, 596, 600, 602, 621, 625, 626, 643 |
| `779` | Servers sharing a components cache leave each other's copies alone | should | S | backlog | — |
| `942` | The riskiest code is read through (0.117.0) | must | L | in progress | — |
| `989` | Reading an item by its id asks what opening it asks (0.117.0) | must | M | in progress | — |
| `990` | A copied branch holds only what the person may read (0.117.0) | must | S | in progress | — |
| `991` | Going back to a version keeps to the fields a person may change (0.117.0) | should | S | in progress | — |
| `992` | Publishing a workspace and the fields a person may not change (0.117.0) | should | S | ready | 991 |
| `993` | Publish alone and writing a page (0.117.0) | should | S | ready | — |
| `994` | What Settings lets somebody read (0.117.0) | should | S | ready | — |
| `995` | A search total counts only what the caller may open (0.117.0) | could | S | ready | — |
| `1003` | A draft or its preview asks for the Pages area (0.117.0) | must | S | in progress | 989 |
| `1010` | A copy of a members-only page isn’t opened to everyone (0.117.0) | must | S | ready | — |

### Epic J — Forms

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `092` | Form entries are deleted on a schedule | should | S | ready | — |
| `774` | New form joins an extension's type and function | could | M | backlog | 747, 750 |
| `883` | A form entry raises an event (0.118.0) | should | M | ready | — |

### Epic K — Moving content

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `100` | Clone an environment, anonymised | should | L | ready | 108 |
| `495` | A template made through the API is a workspace's, where workspaces are required | should | S | abandoned | superseded by 498 |
| `978` | A staged import changes only what its file holds (0.117.0) | must | M | ready | — |
| `979` | An answer given to an import is kept (0.117.0) | must | M | ready | — |
| `980` | A staged import keeps people’s edits, as the check says (0.117.0) | must | M | ready | 979 |
| `981` | An import never publishes an unfinished draft (0.117.0) | must | S | ready | — |
| `982` | Values for each environment survive export and import (0.117.0) | must | S | ready | — |
| `983` | Content files hold all of a block and of a media folder (0.117.0) | must | M | ready | — |
| `984` | What is imported lands where the file has it (0.117.0) | must | M | ready | 947 |
| `985` | A replace, and its undo, leave the site as they say (0.117.0) | should | M | ready | 836, 957 |
| `986` | A change sent to another site brings all of it (0.117.0) | should | S | ready | — |
| `1016` | A package waiting in a workspace isn’t taken for one in Main (0.117.0) | must | S | ready | — |

### Epic L — Routing

Every story in this epic is done: see [`completed.md`](completed.md).

### Epic M — Running at scale

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `121` | Reads from a Postgres replica | could | M | ready | 174 |
| `185` | Several API nodes behind one load balancer | should | L | ready | 187 |
| `820` | A small site stops workspace processes sooner | should | S | ready | 818 |
| `884` | A site says when something goes wrong (0.117.0) | should | L | ready | — |

### Epic N — The assistant (closed with 179)

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `130` | The assistant converts Razor views | could | M | abandoned | 070 |

### Epic O — Building a site

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `142` | Blogging basics: taxonomies, archives and feeds | should | M | on hold | — |
| `143` | Comments with moderation | could | M | on hold | — |
| `144` | Themes configured without code | could | L | on hold | — |
| `212` | Streaming and Suspense | could | L | ready | 206, 258 |
| `213` | Image, Link and Script components | should | M | ready | 199 |
| `215` | React on the server | could | XL | on hold | 206, 209, 212 |
| `218` | Build islands ahead of time | could | S | ready | 209 |
| `265` | Deferred parts put together by the CDN | could | S | on hold | 263 |
| `371` | Pages served as Markdown | could | M | abandoned | superseded by 450 |
| `449` | A site's public files edited in the back office | could | M | abandoned | superseded by 450 |
| `617` | The site about Crombolo goes live | must | M | ready | 614 |
| `875` | The guides' smaller gaps | could | L | ready | 870 |

### Epic P — The command line

What the CLI lacks against [clispec.dev](https://clispec.dev/) is `150`. The
rest are what the Management API can do that a script or an operator cannot,
short of signing in as a person. Pages, blocks and definitions are edited from the
CLI too (Epic Q); `349` surveys what the back office still does that the CLI
cannot, what is left out and why, and how the rest splits into stories.

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `154` | Redirects as data | could | S | ready | — |
| `155` | Members out and in | could | M | abandoned | superseded by 477, 478 |
| `889` | A block is changed and published to Main in one command | could | M | ready | 862 |
| `944` | Emptying the recycle bin reaches the Library (0.117.0) | should | S | ready | — |

### Epic Q — A site from the command line

A whole working site — schema, content, media, people and access — set up from
an empty folder with the CLI alone, scriptable in CI, never opening the back
office. Most of it is already files or commands; these are the gaps. Content is
declared as content files compiled to a bundle and applied through the
existing import (`163`), not mirrored as imperative commands. A CI job signs in
to a remote with its provider's identity token (`160`), and a remote takes a
bundle short of a whole push, bounded by `CROMBOLO_REMOTE_ACCESS` (`167`).
User groups are files (`228`); member groups, users and members are each environment's, set by command. Stories `247`–`252` make
the CLI the way a site's definitions are set up and changed, with the schema's
files kept as the committed record nobody has to open.

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `162` | User and member groups as files | should | M | abandoned | dropped: user groups are files since 228, the rest is set by command |
| `261` | Crombolo on Windows | could | L | on hold | — |
| `369` | A person lets a tool skip a workflow, through their provider | could | S | on hold | 367 |

### Epic R — Architecture and reliability

Follow-ups from the architecture review against the eight greenfield targets.
The baseline was approximately **3.1/5** overall: extension API 3, application
layer 3, publishing consistency 3.5, reads and caching 3, concurrency and side
effects 2.5, persistence 4, frontend simplicity 2, and runtime composition 3.5.
These are design assessments, not security certification or new benchmark
results. The existing versioned storage and vendored editor remain deliberate
choices; replacing either is not a deliverable in this epic.

Start with shared content operations (`170`), durable events (`171`) and stale
edit protection (`172`). The supported extension boundary (`173`) and published
snapshot checkpoints (`174`) can start independently. Checkpoints unblock read
replicas (`121`) and measured cache growth (`175`); durable events underpinned
the jobs of `187`; where they run is the hosting platform's story now, `176`
having moved to its board on 2026-10-30. Version-history cleanup remains `082`.

The stories describe proposed outcomes and record decisions to resolve before
implementation; creating them does not settle those architectural choices.

Every story in this epic is done: see [`completed.md`](completed.md).
| `647` | Bun workers soak tested for running actions | could | S | backlog | — |
| `648` | Server actions run in a worker, swapped when they change | could | L | backlog | 644, 647, 649 |
| `649` | An action in a worker reaches the site through the server | could | L | backlog | 644 |
| `776` | The command line's tests share a start | should | M | in progress | — |
| `945` | Publishing on a large site doesn’t wait for the whole site (0.117.0) | must | M | in progress | — |
| `951` | A benchmark that gets worse is noticed (0.117.0) | must | S | backlog | 945 |
| `952` | A server stopped halfway leaves a sound site (0.117.0) | must | M | ready | 940 |
| `960` | A published change keeps its media files (0.117.0) | must | M | ready | — |
| `961` | Emptying the media bin takes only what is in it (0.117.0) | must | S | ready | — |
| `962` | A scheduled time is kept until it is done (0.117.0) | must | S | ready | — |
| `963` | An upload is safe while it is being saved (0.117.0) | should | S | ready | — |
| `964` | A job runs once, where it can (0.117.0) | must | M | ready | — |
| `965` | A translation interrupted is tried again (0.117.0) | should | S | ready | — |
| `1000` | A publish that fails leaves nothing of itself (0.117.0) | must | M | ready | — |
| `1001` | A server that is behind says so and catches up (0.117.0) | must | M | ready | — |

### Epic S — Workspaces and changes

Planned on 2026-11-19. Today every change lands straight in what a site shares, and a
bundle is a whole site, so nobody can say what a push carries. These stories make one
piece of work a **workspace**: opened in a moment, holding its own pages, types and
files over what the site shares (**Shared**), looked at on an address of its own, and
**merged** whole. A merged workspace is a **change**, with an author and a history, and a
change is what moves between sites.

- `375`–`378` and `390` are what a workspace holds (pages, schema, code files, media)
  and how it runs;
- `379` and `380` are looking at one and merging it;
- `381` and `382` are the record: every change kept, every item with its versions, and
  no content lost by accident;
- `383` moves a change from one site to another, which is what a host's deployment
  steps are built from;
- `387` gives a property a value per environment, and `388` lets a site that only
  serves refuse edits, so that a site can be made in one place and served from another;
- `384` and `386` are the back office and the command line. `385`, in Epic C, puts
  media under Content so the switch covers everything a workspace holds.

A workspace is its owner's and shared with whom they choose, and a site can require one
for every edit, so that what it shares changes only by a merge. Open, change, merge
becomes the way to work on a local site too. The stories record
decisions to settle before each starts; `374` overlaps `386` and should be read against
it.

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `454` | Extensions in a workspace | should | XL | abandoned | superseded by 459 |
| `715` | A page opened as it was at a version in its history | should | M | backlog | 368, 592, 714 |
| `835` | The code a workspace needs goes in as it is published | should | XL | ready | — |
| `878` | A site is connected to Slack (0.118.0) | should | L | ready | — |
| `879` | A person links their Slack account (0.118.0) | should | M | backlog | 870, 878 |
| `880` | Slack says what waits and what went live (0.118.0) | should | L | backlog | 878, 879 |
| `881` | A workspace is approved or rejected in Slack (0.118.0) | should | L | backlog | 879, 880 |
| `882` | A guide to Slack (0.118.0) | should | S | backlog | 881, 885 |
| `885` | Slack tells of pages, form entries and problems (0.118.0) | should | M | backlog | 880, 883, 884 |
| `896` | Two workspaces can each add a language | should | M | abandoned | superseded by 946 |
| `898` | Pages are written in a language before it is published | should | L | abandoned | superseded by 946 |
| `918` | A dictionary file is imported into a workspace (0.118.0) | should | M | ready | 895 |
| `938` | Operations are tried one after another (0.117.0) | must | L | in progress | 892, 926, 930, 931, 934, 935 |
| `939` | Operations are tried on sites set up as real ones are (0.117.0) | must | M | backlog | 938 |
| `946` | Languages are settings of the whole site (0.118.0) | should | L | ready | — |
| `943` | Media deleted by hand can be undone (0.117.0) | should | M | ready | — |
| `949` | Both databases end the same (0.117.0) | must | S | backlog | 938 |
| `950` | A site comes back the same (0.117.0) | must | S | backlog | 938, 940 |
| `953` | Operations are tried two at once (0.117.0) | must | M | backlog | 938, 940 |
| `955` | An undo never opens what was for members only (0.117.0) | must | S | in progress | — |
| `956` | Two changes to one page can be undone one after the other (0.117.0) | must | M | in progress | — |
| `957` | Undoing an undo leaves the record right (0.117.0) | must | M | in progress | — |
| `958` | A change reopened as a workspace holds all of it (0.117.0) | should | M | ready | — |
| `959` | An undo and its versions say what they leave (0.117.0) | should | S | ready | 955 |
| `967` | Workspaces published together keep each other’s work (0.117.0) | must | M | ready | — |
| `968` | Clearing out idle workspaces leaves the ones in use (0.117.0) | must | S | ready | — |
| `969` | A scheduled release publishes at its time (0.117.0) | must | S | ready | — |
| `970` | A change copied to another workspace keeps its move (0.117.0) | should | S | ready | — |
| `971` | What was agreed to is what is published (0.117.0) | should | S | ready | 967 |
| `996` | A type moved in Main is still the same type to a workspace (0.117.0) | must | L | ready | — |
| `999` | A file is never written over a change nobody saw (0.117.0) | must | M | ready | 971 |
| `1002` | Updating from Main finds no conflict in languages nobody changed (0.117.0) | should | S | ready | — |
| `1006` | An undo redirects the addresses it changes (0.117.0) | should | S | backlog | 945, 957 |
| `1009` | A value for one environment stays in its workspace (0.117.0) | must | S | backlog | 989 |
| `1011` | Several changes to one branch in a workspace publish and undo as one (0.117.0) | must | L | backlog | 955, 956, 957 |
| `1012` | What is made in a workspace goes last, as in Main (0.117.0) | must | S | ready | — |
| `1014` | A Library item in a folder is brought back in a workspace (0.117.0) | should | S | ready | — |
| `1015` | A page copied or put back in Main is a change like any other (0.117.0) | should | S | ready | — |
| `1017` | Smaller faults with the recycle bin (0.117.0) | could | S | backlog | 957 |

### Epic T — Types and templates

Planned on 2026-12-04, from the proposal [`types-and-templates.md`](../proposals/types-and-templates.md).
Every page type gets exactly one template, found by its name, and everything a site holds
in TOML becomes a TypeScript file in a restricted form, read and never run, that a
template imports for its types.

- `496` and `497` are the format: reading it and writing it;
- `498` and `499` are the template: one per type, typed from its type;
- `500` and `501` are the back office: the tree by kind, and the Template and Source tabs;
- `502`–`504` are the rest of what a site holds: set-up, forms and workflows, content;
- `505` and `508` are what moves: workspaces, changes and bundles, and the
  public package;
- `507` converts a site, and `509` removes the old format.
- `511` calls a form's workflows its handlers, before `503` gives them a TypeScript key.
- `512` measures the compiler over a large site's content, once TypeScript 7.1 is stable.

**Built in one pass, on a branch of its own in a separate worktree, and merged when `509`
is done.** The release that carries it is a hard cut-over: no release reads both formats.
On the branch both are read until `509`, so its own sites keep working while they are
converted. A type's definition sits beside its template under `components/`, and
everything there is code: edited with the Code grant, carried with "Install code", and
locked where the code is locked. The stories record decisions to settle before each starts.

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `506` | A type imported with several templates keeps one | should | S | abandoned | superseded by 498, 508 |
| `512` | A big site's content checked by the compiler | could | M | backlog | 504, 373 |
| `932` | A type file is imported from the back office | should | M | ready | 923 |
| `972` | A type others are built from can’t be deleted from under them (0.117.0) | must | S | in progress | — |
| `973` | Blocks inside areas survive a sync (0.117.0) | must | M | in progress | — |
| `974` | Purging types leaves what a workspace still uses (0.117.0) | must | S | in progress | — |
| `975` | A field given another editor keeps and holds its text (0.117.0) | must | L | ready | — |
| `976` | A required field can be renamed and released (0.117.0) | must | S | ready | — |
| `977` | A sync’s smaller faults (0.117.0) | could | S | ready | — |
| `997` | Folders of copies and of the bin are told rightly (0.117.0) | should | S | ready | — |
| `998` | A type’s new layout is published (0.117.0) | must | M | ready | — |
| `1008` | A type deleted or moved goes whole (0.117.0) | should | S | ready | 1005 |
| `1013` | A type deleted and made again, or undone with its pages (0.117.0) | should | S | backlog | 972 |

### Epic U — The Components tab

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `761` | A component saved in Main is taken at once, on every server | should | S | ready | — |

### Epic V — Commerce

Planned on 2026-12-13, from the proposal [`commerce-shopify.md`](../proposals/commerce-shopify.md).
A site sells what a commerce platform holds: the platform keeps products, prices, stock,
the cart, checkout and orders, and Crombolo keeps the pages around them. Shopify is the
first platform, through `@crombolo/shopify`, on a connector a second can implement.

- `565` is the connector, and `569` is Shopify;
- `566` and `567` are products in pages: picked, then read in a template;
- `568` keeps prices and stock fresh, and the site answering when the shop does not;
- `570` and `571` are the catalogue: a page for every product, and listings and search;
- `572` and `573` are buying: the cart and checkout, and customer accounts;
- `574`–`576` are the back office's screen, sites leaving Umbraco Commerce, and the guide
  and demo.
- `578` stocks a shop from the CLI and runs the demo against a real Shopify store. Exporting
  an Umbraco Commerce catalogue belongs with the Umbraco importer, outside this repository (279).
- `610` gives a front end built apart the customer's orders and addresses, through the Delivery
  API.

Commerce is an optional extra: with no connector named, nothing of it shows, no menu
item, data type, page type or screen, except the item that sets it up (`574`).

Stop after `570` to look at a real site before the cart. The stories record decisions to
settle before each starts.

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `610` | A front end built apart shows a customer's account | should | M | ready | 573, 576, 578 |
