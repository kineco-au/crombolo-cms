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
| `941` | A release is tried by others before it is out | must | M | backlog | — |
| `954` | A lived-in site is upgraded (0.117.0) | must | M | in progress | 940 |
| `1172` | Help for sites older than 0.116.0 goes (0.119.0) | should | L | ready | — |

### Epic C — The backoffice, end to end

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `272` | Shared Library elements inside block editors | should | L | ready | 027, 277, 345 |
| `274` | Who else is editing a page | could | L | ready | 172 |
| `1269` | A save that went through is not reported as somebody else’s change (0.119.0) | should | S | backlog | 1263 |
| `1321` | Health warnings are shown in the back office without being looked for (0.119.0) | should | M | ready | 1285 |
| `1331` | A page's row in the tree is read out in the language it is shown in (0.119.0) | should | S | ready | — |
| `1336` | Every link in the back office has a colour of its own (0.119.0) | could | S | ready | — |
| `826` | The preview follows as you type | should | L | ready | 582 |
| `1351` | The guides of the back office are followed by a test (0.119.0) | should | L | backlog | 1125, 1349 |

### Epic D — Members and identity

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `590` | SAML sign-in and SCIM provisioning | could | L | ready | 031 |
| `754` | An action signs a member in | should | M | ready | 733 |
| `1303` | A member type made on the screen is offered under Create member (0.119.0) | should | S | ready | — |

### Epic E — Cross-cutting

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `333` | How far Windows is from running the suite | could | S | ready | — |
| `587` | A/B tests and segments for visitors | could | L | ready | 263 |
| `631` | Matomo | should | S | ready | 602 |
| `363` | Crombolo development tried on a Windows machine | could | S | on hold (needs a Windows 11 machine) | 334 |
| `373` | TypeScript 7.1 | could | S | backlog (waits for TypeScript 7.1's stable release) | — |
| `886` | Webhooks hear what they miss today (0.119.0) | should | L | backlog | 918, 946, 1119 |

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
| `916` | An extension reaches the Library (0.119.0) | could | M | backlog | 906, 1119 |
| `1226` | A host installs the code a change holds, and names what it installed (0.120.0) | should | L | backlog | 1220, 1222 |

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
| `1031` | No route answers odd input with a server error | should | M | ready | — |
| `1320` | An open back office is told of published media and Library items as what they are (0.119.0) | should | S | ready | 1311 |
| `1034` | Every route is tried as every kind of person (0.119.0) | must | L | backlog | 1091 |
| `1091` | Every route says what it asks of the person (0.119.0) | must | L | backlog | 1119, 1120, 1123 |
| `1254` | A test says which database it runs on, and a Postgres run is on Postgres (0.119.0) | must | M | backlog | — |
| `1305` | A setting an extension can't start with is not published without a word (0.120.0) | should | M | ready | — |
| `1306` | A workspace sent for approval as a workflow is removed waits under one that is there (0.118.0) | must | S | in progress | 1097 |
| `1314` | No file is read or written in the store while a transaction is open (0.118.0) | must | L | in progress | — |
| `1315` | Housekeeping of media files holds no transaction while it deletes (0.119.0) | should | S | ready | — |
| `1316` | Applying or importing a package of pages says what it will do to the pages (0.119.0) | should | S | ready | — |
| `1318` | A staging that a stopped server cut short is said before its workspace is published (0.119.0) | should | S | ready | 1257, 1314 |
| `1319` | A workspace that is published with the whole of a package clears the note an import of it left (0.119.0) | should | S | ready | 1119 |
| `1322` | An import that was undone is never finished afterwards (0.118.0) | must | S | in progress | — |

### Epic J — Forms

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `092` | Form entries are deleted on a schedule | should | S | ready | — |
| `774` | New form joins an extension's type and function | could | M | backlog | 747, 750 |
| `883` | A form entry raises an event (0.120.0) | should | M | ready | — |

### Epic K — Moving content

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `100` | Clone an environment, anonymised | should | L | ready | 108 |
| `495` | A template made through the API is a workspace's, where workspaces are required | should | S | abandoned | superseded by 498 |
| `1090` | An import and a change from another site place items by the same rules (0.119.0) | should | M | backlog | 1078, 1079, 1080, 1081, 1082, 1088, 1119, 1120 |
| `1094` | What each way of importing decides for itself is listed (0.119.0) | should | S | backlog | 1090, 1119, 1120, 1123 |
| `1095` | An import is planned once (0.119.0) | should | L | backlog | 1094, 1189, 1192 |
| `1168` | A site that lacks a media file itself can still be copied (0.119.0) | should | S | ready | — |
| `1181` | Replacing a site is one operation (0.119.0) | should | M | backlog | 1095, 1119 |
| `1326` | A second site takes a deletion and its undo of a page that had a draft (0.119.0) | should | S | backlog | 1302, 1123 |
| `1338` | An import cut short in a container of its own is finished by another server (0.119.0) | should | M | backlog | 1284, 1295, 1322 |

### Epic L — Routing

Every story in this epic is done: see [`completed.md`](completed.md).

### Epic M — Running at scale

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `121` | Reads from a Postgres replica | could | M | ready | 174 |
| `185` | Several API nodes behind one load balancer | should | L | ready | 187 |
| `820` | A small site stops workspace processes sooner | should | S | ready | 818 |
| `884` | A site says when something goes wrong (0.119.0) | should | L | ready | — |
| `1182` | Each server is told what to forget in one way (0.119.0) | should | M | backlog | 1201 |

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
| `875` | The guides' smaller gaps (0.119.0) | could | L | backlog | 870, 918, 946, 1125 |
| `1280` | A site's own code writes to a workspace it names (0.119.0) | must | M | backlog | 1119 |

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
| `1169` | A command a site doesn’t offer says so, and not that the site is too old (0.119.0) | should | S | ready | — |
| `1177` | A command works the same in a folder and on a hosted site (0.119.0) | should | L | backlog | 1120 |
| `1179` | A refusal is written one way (0.119.0) | should | M | backlog | 1091, 1187 |
| `1299` | A hosted site’s languages are added, changed and listed from the command line (0.120.0) | should | S | ready | — |
| `1353` | A quick job on a hosted site is told at once (0.119.0) | could | S | ready | 1257 |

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
| `1266` | A second site opened beside this one reads its own settings to the end (0.119.0) | should | L | ready | 1264 |
| `1288` | A webhook given a type that isn't there says so on Postgres as on SQLite (0.120.0) | could | S | backlog | — |
| `1270` | What a site sealed with another site's secret is sealed again under its own, in one go (0.119.0) | should | M | ready | 1267 |
| `369` | A person lets a tool skip a workflow, through their provider | could | S | on hold | 367 |
| `1348` | Start only starts, and a database is made by its own command (0.119.0) | should | L | ready | 1278 |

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
| `951` | A benchmark that gets worse is noticed (0.119.0) | must | S | backlog | 945 |
| `1029` | The pairs and sequences try big branches, more set-ups and slow work | should | M | backlog | 938, 939 |
| `1030` | What the screens send is tried in the sequences | should | M | backlog | 938 |
| `1032` | A test notices code broken on purpose | should | M | ready | — |
| `1033` | Random sequences are run each night (0.117.0) | must | S | in progress | — |
| `1035` | What changed is read through before each release | should | S | ready | — |
| `1037` | The database refuses what the damage check looks for | should | L | ready | 940 |
| `1092` | What pages, media and the Library do differently is listed (0.119.0) | should | S | backlog | 1119 |
| `1093` | Moving, ordering, binning and deleting are written once for all three trees (0.119.0) | should | L | backlog | 1092, 1202 |
| `1097` | Work cut short is noted in one journal and finished by one runner (0.118.0) | must | L | in progress | 1096 |
| `1098` | A publish writes its files after it commits (0.118.0) | must | M | in progress | 1097 |
| `1263` | On SQLite, a transaction is alone: no other request’s statement runs inside it (0.118.0) | must | L | in progress | — |
| `1099` | Every note of work cut short is in the journal (0.119.0) | should | L | backlog | 1097 |
| `1157` | Every server has a publish's files before it draws by them (0.119.0) | should | L | backlog | 1097, 1098, 1099 |
| `1350` | An import straight into Main is all or nothing (0.119.0) | should | L | backlog | 1099, 1157, 1284 |
| `1104` | What each operation records is listed (0.119.0) | should | S | backlog | 1093 |
| `1105` | An operation says once what it did, and every record is written from that (0.119.0) | should | L | backlog | 1104 |
| `1106` | A dry run is the thing itself, not written (0.119.0) | should | M | backlog | 1088 |
| `1178` | What only Main keeps in files is saved by one function (0.119.0) | should | L | backlog | 1097, 946 |
| `1180` | The schema store goes (0.119.0) | should | M | backlog | 1097, 1099, 1157, 1188 |
| `1234` | Nobody follows a page by e-mail: Umbraco’s page notifications go (0.119.0) | should | S | ready | — |
| `1186` | A long function can’t grow, or arrive, unnoticed (0.119.0) | should | S | backlog | 1100 |
| `1187` | A remote import is received, read, refused, installed and answered, each apart (0.119.0) | should | M | backlog | 1186 |
| `1188` | A site’s settings are read, merged, checked and resolved, each apart (0.119.0) | should | M | backlog | 1186 |
| `1189` | What a bundle may carry, and what a check finds, are worked out apart from reading it (0.119.0) | should | M | backlog | 1186 |
| `1190` | A type is built from its file apart from being saved (0.119.0) | should | M | backlog | 1186 |
| `1191` | A page’s merge is decided from what was read (0.119.0) | should | M | backlog | 1186, 1088 |
| `1192` | Which fields a staged page takes, and whether it is published, are functions (0.119.0) | should | M | backlog | 1186 |
| `1193` | What an approval does is a function of the request and the time (0.119.0) | should | S | backlog | 1186 |
| `1194` | Merging one type file is a function of three texts (0.119.0) | should | S | backlog | 1186 |
| `1195` | What staging again would lose, and the order it leaves, are functions (0.119.0) | should | S | backlog | 1186 |
| `1196` | Whether a person may write these values is asked in one function (0.119.0) | should | S | backlog | 1186 |
| `1197` | Media serving and the back office’s pages are files of their own (0.119.0) | should | M | backlog | 1186 |
| `1198` | How a page is answered, and the middleware chain, are files of their own (0.119.0) | should | L | backlog | 1197 |
| `1199` | The back office’s own handlers are a file for each family (0.119.0) | should | L | backlog | 1197 |
| `1200` | The ways into a workspace are one file (0.119.0) | should | L | backlog | 1197, 1184 |
| `1201` | Extensions are started and stopped while the site runs by a file of their own (0.119.0) | should | M | backlog | 1186 |
| `1202` | The document repository is modules behind one class (0.119.0) | should | L | backlog | 1186, 1088 |
| `1284` | What is saved to a site's files while an import runs is kept, with `1294` (0.118.0) | must | L | backlog | 1097, 1290, 1295 |
| `1334` | A restart that would leave a small site down is refused (0.119.0) | should | M | ready | 1285, 1328, 1339 |
| `1335` | A page keeps its old code until the package its new code needs is installed (0.119.0) | should | L | ready | 1328 |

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
| `878` | A site is connected to Slack (0.120.0) | should | L | ready | — |
| `879` | A person links their Slack account (0.120.0) | should | M | backlog | 870, 878 |
| `880` | Slack says what waits and what went live (0.120.0) | should | L | backlog | 878, 879 |
| `881` | A workspace is approved or rejected in Slack (0.120.0) | should | L | backlog | 879, 880 |
| `882` | A guide to Slack (0.120.0) | should | S | backlog | 881, 885 |
| `885` | Slack tells of pages, form entries and problems (0.120.0) | should | M | backlog | 880, 883, 884 |
| `896` | Two workspaces can each add a language | should | M | abandoned | superseded by 946 |
| `898` | Pages are written in a language before it is published | should | L | abandoned | superseded by 946 |
| `918` | A dictionary file is imported into a workspace (0.120.0) | should | L | backlog | 895, 1119, 1120 |
| `938` | Operations are tried one after another (0.117.0) | must | L | in progress | 892, 926, 930, 931, 934, 935 |
| `939` | Operations are tried on sites set up as real ones are (0.119.0) | must | M | backlog | 938, 1124 |
| `946` | Languages are settings of the whole site (0.120.0) | should | L | backlog | 888, 897, 1119, 1120 |
| `949` | Both databases end the same (0.119.0) | must | S | backlog | 938, 1124 |
| `950` | A site comes back the same (0.119.0) | must | S | backlog | 938, 940, 949, 1124 |
| `953` | Operations are tried two at once (0.119.0) | must | M | backlog | 938, 940, 1124 |
| `1006` | An undo redirects the addresses it changes (0.120.0) | should | M | backlog | 945, 957, 1119, 1120 |
| `1036` | Something can be deleted permanently (0.120.0) | should | M | backlog | 943, 1097, 1148, 1152 |
| `1057` | The back office says what a restored item comes back without | could | S | ready | 1041 |
| `1078` | What a change puts in the bin is in the bin on the other site (0.119.0) | must | L | backlog | 1049, 1119, 1123, 1124 |
| `1079` | Pages and media keep their order on the other site (0.120.0) | should | M | backlog | 1049, 1078, 1119, 1124 |
| `1080` | What a change stops using can be deleted by the same change on the other site (0.120.0) | should | S | backlog | 1049, 1078, 1119, 1124 |
| `1081` | A copy or a move isn't refused on the other site over a name (0.120.0) | should | S | backlog | 1049, 1119, 1123, 1124 |
| `1088` | A workspace reads an item’s place from one module (0.119.0) | must | L | ready | 1087, 1141 |
| `1089` | An undo puts an item back by the same rules (0.119.0) | should | M | backlog | 1088, 1119 |
| `1347` | A revert with later changes opens a workspace to resolve them in (0.119.0) | should | L | backlog | 1119, 1302, 1325, 1333 |
| `1349` | Edit in new workspace is one click, and a workspace is renamed from the bar (0.118.0) | must | M | backlog | 1119 |
| `1324` | What is done in a workspace is undone and redone one step at a time (0.119.0) | should | L | backlog | 1087, 1325 |
| `1323` | A workspace has one Delete, and no recycle bin (0.119.0) | should | L | backlog | 1087, 1324 |
| `1100` | Three clear runs of the sequences before 0.118.0 is released (0.118.0) | must | S | backlog | 939, 949, 950, 953, 1124, and every other story of the release |
| `1102` | Undoing a change and undoing an import are set side by side (0.119.0) | should | S | backlog | 1089 |
| `1103` | An import is recorded and undone as any change is (0.119.0) | should | L | backlog | 1102, 1095 |
| `1113` | An undo of a bin puts back the order inside what was binned | should | S | abandoned | superseded by 1150 |
| `1119` | Main takes changes only from a workspace that is published (0.118.0) | must | L | in progress | 1114, 1120, 1121, 1122, 1126, 1149, 1151, 1222 |
| `1273` | A Library folder is deleted in one step where nothing in it is in use (0.118.0) | must | M | in progress | 1119 |
| `1327` | What a publish warns of is shown in the back office (0.119.0) | should | S | ready | 1302 |
| `1341` | Conflicts are resolved, and not settled, wherever people read of them (0.119.0) | should | S | ready | 1333 |
| `1291` | A deletion for good is not offered to another site (0.120.0) | could | S | ready | — |
| `1308` | The site's own search settings are changed in Main (0.119.0) | should | S | ready | 1119 |
| `1120` | From the command line a change names a workspace and never publishes (0.118.0) | must | L | in progress | 1148 (its step 5 only) |
| `1123` | The rules for a draft in Main are taken out (0.119.0) | must | L | backlog | 1119, 1121, 1122 |
| `1124` | The pairs and sequences of operations do their work in workspaces (0.118.0) | must | L | backlog | 1119, 1120, 1126, 1148 |
| `1325` | Taking back a published change is called Revert (0.118.0) | should | M | in progress | 1119 |
| `1125` | People are told that Main is read only before they upgrade (0.118.0) | must | M | in progress | 1118, 1119, 1121, 1122, 1149 |
| `1126` | The tests set a site up the way a site is changed (0.118.0) | must | L | in progress | — |
| `1143` | A page a taken change brings out of this site’s bin goes live in the languages it is live in there (0.119.0) | should | S | backlog | 1076, 1078, 1119, 1124 |
| `1145` | A page with a draft in Main that the other site was never sent can still be changed there (0.120.0) | should | S | backlog | 1121, 1123 |
| `1153` | What is restored on one site comes back on the other (0.119.0) | must | M | backlog | 1078, 1143, 1151, 1152, 1279 |
| `1155` | Everything that names the recycle bin still answers after the upgrade (0.118.0) | must | M | in progress | 1151, 1152 |
| `1156` | An undone deletion brings back the earlier versions (0.120.0) | should | M | backlog | 943, 1119, 1122, 1152 |
| `1158` | What is kept of a deleted item is erased after a time (0.119.0) | should | M | backlog | 1036, 1152, 1156 |
| `1173` | Publishing is one act, however it was asked for (0.119.0) | should | L | backlog | 1119, 1138, 1193 |
| `1174` | A time belongs to a release alone (0.119.0) | should | L | ready | 1122 |
| `1175` | Whether two workspaces clash is asked one way (0.119.0) | should | L | backlog | 1088, 1174, 1191 |
| `1176` | A workspace says whether a page will be live (0.119.0) | should | L | backlog | 1088, 1123 |
| `1184` | The workspace a request names is looked up in one place (0.119.0) | should | M | backlog | 1091, 1196 |
| `1185` | Putting an item into a workspace, and taking it out, are written once (0.119.0) | should | M | backlog | 1088, 1195 |
| `1206` | What is done straight in Main is a finished change, told at once (0.119.0) | must | L | backlog | 1119 |
| `1281` | A media item renamed in a workspace is answered with its new path (0.119.0) | should | S | ready | — |
| `1296` | A change names a definition file by its place in the site, wherever the site keeps it (0.119.0) | should | M | ready | — |
| `1209` | One person’s changes in a row are shown as one (0.119.0) | should | M | backlog | 1206 |
| `1232` | Who may see a page is kept with the page (0.119.0) | should | L | backlog | 1088, 1119, 1123 |
| `1233` | Hostnames are set in one place, for the whole site (0.119.0) | should | M | backlog | 946 |
| `1235` | A rollback asked for in Main is a change of its own, for review (0.119.0) | should | M | backlog | 1119, 1123 |
| `1241` | Public files are changed in the back office (0.119.0) | could | M | ready | 1221 |
| `1219` | Whether an agent may publish is the site’s choice, and then the person’s (0.119.0) | must | M | backlog | 1120 |
| `1222` | Push, pull, an import and a deploy are each one change with everything in it (0.119.0) | must | L | in progress | 1220, 1221, 1255, 1256, 1257, 1258, 1259 |
| `1258` | A new site is set up from a file of its own (0.119.0) | must | L | backlog | 1098, 1255, 1256 |
| `1243` | `workspace pull` and `workspace push` say without `--yes` what they would do (0.119.0) | should | S | ready | — |
| `1313` | An undo in a workspace puts an item back in its order though the one before it was binned there (0.119.0) | should | S | ready | — |
| `1345` | A workspace’s page lists everything it changes (0.119.0) | should | M | ready | — |
| `1304` | A workspace's tree shows it as it will be: moves, orders and what is binned (0.120.0, provisional) | should | L | ready | — |
| `1352` | A page brought back from the recycle bin isn't shown as live in its history (0.119.0) | should | S | ready | 1151 |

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
| `932` | A type file is imported from the back office (0.119.0) | should | M | backlog | 923, 1119, 1120 |
| `1047` | A site converts a field’s values its own way (0.119.0) | should | M | ready | 975 |
| `1107` | The faults in types are read for what they share (0.119.0) | should | S | ready | — |
| `1183` | What a type’s change costs is worked out once (0.119.0) | should | S | backlog | 1190, 1194 |
| `1231` | A field’s editor and settings are a value in its type’s file, not a thing of their own (0.119.0) | should | L | backlog | 1119, 1142, 1183, 1190 |
| `1307` | A type’s groups keep the ids they were made with when the workspace is published (0.120.0) | should | M | ready | — |

### Epic U — The Components tab

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `761` | A component saved in Main is taken at once, on every server | should | S | ready | — |
| `1344` | The code editor knows the types of the workspace it is in (0.119.0) | should | M | ready | — |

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
