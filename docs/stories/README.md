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
are the one place tracking where each lives.

Each story has the same shape: a header line with its epic, priority
(`must`, `should`, `could`) and size (`S`, `M`, `L`); its dependencies; the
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

## Delivery order

What a running site notices first, measured against the contract with
`bun run coverage:api` and against Umbraco's source for what the contract does
not cover.

| Order | Story | Why here |
|---|---|---|
| 1 | `045` — E-mail delivery | done |
| 2 | `031` — External identity providers | done |
| 3 | `032` — Two-factor sign-in | done |
| 4 | `044` — Webhooks | done |
| 5 | `050` — The Delivery API | The largest absence for anyone wanting headless |
| 6 | `060` — Provenance | A runtime install runs third-party code with the user's session, and nothing names its publisher |
| 7 | `085` — A full Postgres parity run | The conformance suite green on both dialects is the hardening exit |
| — | the rest | Ranked within their epics below; diagnostics and tooling (`047`, `048`) are last because no visitor sees them |

## Stories

### Epic A — Foundations

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `001` | Skeleton and contract | must | L | done | — |
| `002` | The backoffice boots | must | M | done | 001 |
| `003` | Auth | must | L | done | 002 |
| `004` | Schema and content types | must | L | done | 003 |
| `005` | The vertical slice | must | L | done | 004 |

### Epic B — Packaging and upgrades

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `010` | Packaging | must | M | done | 005 |
| `011` | Schema as code and the value layer | must | L | done | 010 |
| `012` | Framework migrations, hardened | must | M | done | 011 |
| `013` | Pending elements at runtime | must | M | done | 012 |
| `014` | Check, fix, upgrade | must | L | done | 013 |
| `015` | The upgrade dashboard and the static check | must | M | done | 014 |
| `192` | A site's bundle carries its code | should | M | done | 063, 181 |
| `193` | One manifest for the whole bundle | should | M | done | 192 |
| `195` | A bundle's media directory, with its own manifest | should | M | done | 193 |
| `227` | A site's bundle carries its server actions | should | S | ready | 192, 219 |

### Epic C — The backoffice, end to end

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `020` | The document workspace | must | M | done | 005, 015 |
| `021` | The Settings section | must | L | done | 020 |
| `022` | Property editors that need the server | must | L | done | 021 |
| `023` | Media | must | L | done | 022 |
| `024` | Content editing completion | must | L | done | 020 |
| `025` | Variants and localisation | must | M | done | 024 |
| `026` | Users and user groups | must | L | done | 020 |
| `027` | The Library section (elements) | should | M | done | 024 |
| `028` | Approval before publishing | should | L | done | — |
| `029` | Scheduled publishing through approval | could | M | done | 028 |
| `182` | Extensions can dock a panel beside the back office | should | M | done | — |
| `228` | User groups a site declares in files | should | M | done | 028 |
| `229` | A workflow nobody can approve says so | should | S | done | 028 |
| `234` | A Settings landing page of cards | should | L | done | 021, 235 |
| `235` | A fork of Umbraco's back-office client | should | L | done | — |
| `236` | An overview to sign in to, and a guide in the empty site | should | M | done | — |
| `237` | The back office in the mock-up's colours | should | M | done | 236 |
| `238` | Bundles in Settings | should | L | done | 234 |
| `266` | Library elements publish the cultures chosen, and when scheduled | must | S | done | 027 |
| `267` | The Public access dialog shows a page's rules | must | S | done | 024 |
| `268` | Scheduled pages and elements are marked in the tree | should | S | done | 029, 266 |
| `269` | The pages list view searches, sorts and names who edited | should | M | done | 024 |
| `270` | Pickers that ignore a user's start nodes | should | M | done | 022, 026 |
| `271` | The copy dialog does not offer to relate a copy | could | S | done | 046 |
| `272` | Shared Library elements inside block editors | should | L | backlog | 027, 277, 345 |
| `274` | Who else is editing a page | could | L | ready | 172 |
| `275` | Crombolo's own back-office screens are accessible | should | M | ready | 235 |
| `276` | The pages list view sorts by its property columns | could | M | done | 269 |
| `277` | The back office on Umbraco 19 | should | L | ready | 235 |
| `345` | The Single Block | should | L | done | — |
| `456` | The block editors behave as Umbraco's | must | L | done | 184, 345 |
| `429` | Users are in Settings | should | M | done | 234, 385 |
| `433` | Service accounts in Settings | should | M | done | 026, 207, 298, 389, 405, 429 |
| `288` | The overview is the home of the back office | should | M | done | — |
| `289` | A second-level menu under Content | should | L | done | 288 |
| `291` | A session ending asks you to sign in, on every screen | should | S | done | — |
| `292` | Plain `.ts` files beside the views | should | M | done | — |
| `293` | One form in every language | should | M | done | — |
| `294` | Dictionary suggestions in the form editor | could | S | done | 293 |
| `295` | Every form word has a box in the form editor | should | S | done | 294 |
| `296` | Admins choose what a group sees under Content | should | L | done | — |
| `297` | Dictionary words as chips, in forms and on pages | should | L | done | 293, 294 |
| `322` | Settings is one grant again | should | M | done | 296 |
| `338` | A user group is set up in levels, not checkboxes | should | XL | done | 302 |
| `385` | Every place under Content has its own permission and address | should | XL | done | 289, 322 |
| `419` | Content is what a workspace holds | should | L | done | 385, 392 |
| `339` | Where a user may work comes only from their groups | could | M | done | 338 |
| `342` | The schema is exported and imported from Settings | should | L | done | — |
| `343` | The content mode is development or production | should | S | done | 337 |

### Epic D — Members and identity

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `030` | Members and member types | must | L | done | 023, 026 |
| `031` | External identity providers | should | L | done | 030 |
| `032` | Two-factor sign-in | should | M | done | — |
| `033` | Entra settings bundle | could | M | done | 031 |
| `034` | An unattended install seeds an API client | should | S | done | 031 |
| `035` | A member created without a password | should | S | done | 031 |
| `196` | Media only the right people can read | should | L | done | 030, 031 |
| `203` | Media member permission defaults | must | M | done | 196 |
| `204` | Public, Private and Custom media access | should | M | done | 203 |
| `205` | Media Public Access with inherited permissions | should | M | done | 204 |
| `191` | Azure AD B2C user flows for members | should | M | done | 031 |
| `432` | Imported members keep their provider sign-in | must | M | done | 031 |
| `282` | A member resets their password | should | M | done | — |
| `305` | An identity provider the config declares can be locked | should | S | done | — |
| `314` | An administrator sees the back office as a group does | should | M | done | — |
| `389` | Users managed from outside the site | should | S | done | 031, 034 |
| `391` | The code setting says what it locks | should | S | done | 343, 385 |
| `444` | A site's members held by another site | should | L | done | 030, 034, 388, 443, 445 |
| `445` | A provisioned member is changed only by what provisioned it | should | S | done | 030, 034, 035 |
| `446` | A site open only to its back-office users | should | M | done | 031, 305 |
| `448` | The command line manages members held by another site | must | M | done | 444 |
| `461` | Members held by another site say when that site can't be reached | should | S | done | 444 |

### Epic E — Cross-cutting

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `040` | The log viewer | should | M | done | — |
| `041` | References and content-type transfer | should | M | done | — |
| `042` | Redirects and the URL tracker | must | M | done | — |
| `043` | Search over content | must | L | done | — |
| `044` | Webhooks | should | M | done | — |
| `045` | E-mail delivery | must | M | done | — |
| `046` | Relations and relation types | could | S | done | 041 |
| `047` | Diagnostics: health checks, telemetry, profiling and troubleshooting | could | M | done | — |
| `048` | The rest of the contract | could | M | done | — |
| `049` | Light and dark in the back office | should | M | done | — |
| `183` | Find content by its properties | should | M | done | 043 |
| `262` | Telemetry that reaches the tools you already watch | should | L | done | 047 |
| `273` | Search through providers a site can replace | could | L | done | 043, 140 |
| `333` | How far Windows is from running the suite | could | S | ready | — |
| `334` | A Windows developer works through Docker | could | M | done | — |
| `363` | Crombolo development tried on a Windows machine | could | S | on hold (needs a Windows 11 machine) | 334 |
| `335` | A key vouches for an extension only when the site trusts it | must | M | done | 316, 324 |
| `340` | E-mail is set up in Settings, and takes effect at once | should | M | done | 045 |
| `373` | TypeScript 7.1 | could | S | backlog (waits for TypeScript 7.1's stable release) | — |

### Epic F — Headless

What a single-page app or any other front end built apart from the site needs
around the read API. `051` comes first: until the API answers cross-origin
requests, only server-side and build-time front ends can call it.

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `050` | The Delivery API | should | L | done | — |
| `051` | An app on another site reads the API | must | S | done | — |
| `052` | Types for every content type | should | M | done | — |
| `053` | An app previews drafts | should | L | done | 051 |
| `054` | One lookup answers a route | should | M | done | — |
| `055` | Search and sharing details reach the app | should | S | done | — |
| `056` | An app renders a form itself | could | M | done | 051 |
| `057` | A CDN can cache the site and the API | should | L | done | — |
| `058` | Translations, menus and site settings reach the app | could | L | done | 141 |
| `216` | Rich text as JSON | should | M | done | — |
| `217` | Pages only an app renders | could | S | ready | 208 |
| `258` | A page says whether it changed without being rendered | should | M | done | 057, 174 |
| `259` | Lifetimes that suit a shared cache | should | S | done | 057, 258 |
| `260` | Stylesheets and scripts at addresses that change with their content | should | M | done | 057 |
| `347` | Harbourstone as a single-page app | could | L | done | 051, 053, 054, 208, 348 |
| `348` | The Delivery API serves what the site publishes, with no setup | should | S | done | 050, 051 |

### Epic G — Trusting and extending bundles

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `060` | Provenance: where a bundle's code came from | should | L | done | 010 |
| `061` | Reviewed publishers | could | M | ready | 060 |
| `062` | Tables a bundle owns | should | L | done | 063 |
| `063` | A bundle is an npm package | should | L | done | — |
| `178` | The back office vouches for its user to a host | should | S | done | 063, 177 |
| `181` | A host installs a site's bundles | should | S | done | 063 |
| `186` | Member and public routes for server bundles | should | M | done | 030, 063 |
| `187` | Background and scheduled work for the site and its bundles | should | M | done | 063, 171, 222 |
| `188` | File storage for server bundles | should | M | ready | 063, 246 |
| `198` | Server bundles create media as the member | should | M | done | 186, 196 |
| `189` | A schema of the site's own | should | L | done | 062, 173, 221 |
| `194` | Installing server code takes an explicit yes | must | S | done | 063, 181 |
| `222` | Bundles ask for permissions | should | L | done | 063, 194 |
| `244` | The provenance check from the host entry | should | S | done | 060 |
| `346` | A granted extension starts without a restart | should | M | done | 311 |
| `372` | The host token names the host's own sign-in | should | S | done | 178, 305, 364 |

### Epic H — Importing a site

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `070` | Import schema, content and views | should | L | done | — |
| `071` | Import members, users, redirects, protected pages and schedules | should | L | done | 070 |
| `073` | Import a WordPress site | should | L | on hold | 141, 142 |
| `278` | A site can be written from the public package | should | S | done | — |
| `279` | The Umbraco importer leaves the CMS | should | M | done | 278 |
| `393` | A bundle's user groups arrive as they were | should | M | done | 071, 385 |

### Epic I — Hardening

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `080` | Install and upgrade flows | should | M | done | 015 |
| `081` | Concurrency and locking under load | should | M | done | — |
| `082` | Version cleanup at scale | could | S | ready | — |
| `083` | Audit log | should | M | done | — |
| `084` | Problem-details parity | should | M | ready | — |
| `085` | A full Postgres parity run | must | M | done | — |
| `086` | Performance of the tree and the published cache | should | M | done | — |
| `087` | A ready-to-run container image | should | M | done | — |
| `088` | A read-only group changes nothing | must | M | done | 023, 026, 027, 028 |
| `200` | Bundle import fixtures close before reset | must | S | done | — |
| `201` | Postgres load and benchmark shards | should | S | done | — |
| `300` | Checking a bundle runs none of its code | must | S | done | — |
| `301` | A webhook reaches only what it should | must | M | done | — |
| `302` | A group's owners decide who is in it | should | M | done | — |
| `303` | A bundle's code lands only in code folders | could | S | abandoned | superseded by 306, 312 |
| `304` | Every request a user sets up goes only outside | should | M | done | 301 |
| `306` | A site package says what it is | must | L | done | — |
| `307` | An extension writes none of the site's code | must | S | abandoned | merged into 306, 312 |
| `308` | Each permission an extension asks for says why | must | XL | done | — |
| `309` | A grant is what lets an extension run | must | M | done | 308 |
| `310` | A granted extension runs without wiring | must | M | done | 309 |
| `311` | A Deno process per extension | must | XL | done | 310 |
| `312` | An extension's templates render in its own process | must | L | done | 311 |
| `313` | The back office reaches only the origins extensions declared | should | S | done | 308 |
| `318` | The host's origin is in the back office's content security policy | must | S | done | 313 |
| `319` | A host vouches for the site bundles it applies | should | S | done | 316 |
| `315` | A typed SDK for extensions | could | L | ready | 308 |
| `316` | A site bundle is applied only from a key you trust | must | M | done | 306 |
| `317` | An administrator sets where a page's search and sharing values come from | should | M | done | — |
| `320` | An extension's back-office code is asked for, built and kept apart | must | L | done | 311, 308 |
| `321` | A host provisions custom-table owners itself | should | M | done | 189, 311 |
| `323` | An extension's screens are described, not shipped | must | XL | done | 311 |
| `324` | The install panel says what you accept at a glance | must | L | done | 308, 320, 325 |
| `325` | An extension acts for the person using it | should | L | done | 309 |
| `326` | An extension installs into a root of its own | should | L | done | 311 |
| `327` | What each extension did | should | L | done | 309, 311, 325 |
| `328` | Removing an extension leaves nothing | should | L | done | 326, 321 |
| `329` | Redirects and Entra describe their screens | must | L | done | 323, 324 |
| `330` | An extension's templates carry no script | must | S | done | 312 |
| `331` | An extension intercepts the paths it names | could | L | ready | 311, 327 |
| `332` | A host installs extensions into their roots | should | M | done | 326 |
| `336` | A bundle's components are installed as code | must | M | done | — |
| `337` | The back office writes templates only where the site allows | should | S | done | — |
| `435` | An extension runs only what was installed, and writes no script into the site | must | L | done | 311, 312, 330 |
| `459` | An extension owns a root of the site, and runs on every node | should | XL | done | 311, 312, 321, 326, 328, 380 |

### Epic J — Forms

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `090` | Choices from a prevalue source | should | M | done | — |
| `091` | An e-mail template for the send-e-mail workflow | should | M | done | — |
| `092` | Form entries are deleted on a schedule | should | S | ready | — |
| `093` | A multi-page form steps a page at a time | could | M | done | — |
| `094` | The form designer edits layout | should | M | done | — |
| `095` | Field and workflow types from a bundle | could | L | done | — |
| `202` | A page's form picker shows its fields | must | S | done | — |
| `239` | Forms in the Library | should | L | done | 027, 202 |

### Epic K — Moving content

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `100` | Clone an environment, anonymised | should | L | ready | 108 |
| `101` | The dry run predicts publish refusals | could | S | done | — |
| `102` | Per-property conflict resolutions | could | M | done | — |
| `103` | Resolve transfer conflicts in the backoffice | should | M | done | — |
| `104` | A whole site in one file | should | M | done | 106 |
| `105` | Start a site from a file | should | L | done | 104, 106 |
| `106` | An imported schema reaches the schema store | must | S | done | — |
| `107` | The remote protocol | should | L | done | 104, 105, 106 |
| `108` | crombolo pull and push | should | M | done | 107 |
| `177` | A host's own bundles stay with the host | should | S | done | 063, 104 |
| `226` | Picked packages carry forms and approval workflows | should | M | done | 233 |
| `233` | A Bundle Editor of Crombolo's own | should | L | done | — |
| `283` | Library folders travel with their elements | should | M | done | — |
| `424` | A replace takes the file's schema whatever its version | should | M | done | 105 |
| `427` | A site file carries the schema the site has | should | M | done | 104, 424 |
| `453` | An import says whether it moved the schema | should | S | done | — |

### Epic L — Routing

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `110` | URL options Umbraco sites rely on | could | S | done | — |

### Epic M — Running at scale

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `120` | Cache instructions arrive without polling | could | S | done | — |
| `121` | Reads from a Postgres replica | could | M | ready | 174 |
| `185` | Several API nodes behind one load balancer | should | L | ready | 187 |
| `197` | Media cached apart from pages | should | L | done | 171, 174, 196 |
| `246` | The Media section at a million items | should | L | done | 197 |
| `223` | A worker role that runs only the jobs | could | L | done | 187 |

### Epic N — The assistant (closed with 179)

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `130` | The assistant converts Razor views | could | M | abandoned | 070 |
| `179` | The assistant leaves the CMS | should | M | done | 178 |

### Epic O — Building a site

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `140` | Site search for visitors | should | M | done | — |
| `141` | Navigation menus | should | M | done | — |
| `142` | Blogging basics: taxonomies, archives and feeds | should | M | on hold | — |
| `143` | Comments with moderation | could | M | on hold | — |
| `144` | Themes configured without code | could | L | on hold | — |
| `184` | Blocks render their own components | should | M | done | — |
| `199` | Crop URLs with Umbraco's options | should | S | done | 197 |
| `206` | Pages with the site's own logic | should | L | done | — |
| `207` | Members from the site's own code | should | M | done | 206 |
| `431` | Staff screens reach the site's own tables | must | L | done | 189, 211, 289, 320, 323, 324 |
| `437` | The site's own side panels, and modules from its packages | must | M | done | 182, 431 |
| `438` | The site's own code as the back office starts, and panels for everyone | must | S | done | 431, 437 |
| `439` | Conflicts resolved end to end | should | M | done | 085 |
| `440` | Webhooks for media, Library items and emptied bins | should | M | done | — |
| `441` | Webhooks for approvals | should | M | done | 028, 229, 440 |
| `208` | A Next.js front end | should | L | done | — |
| `209` | Interactive islands | should | M | done | — |
| `210` | Middleware | should | M | done | — |
| `211` | Route handlers | should | L | done | — |
| `212` | Streaming and Suspense | could | L | ready | 206, 258 |
| `213` | Image, Link and Script components | should | M | ready | 199 |
| `214` | Live reload and an error overlay | should | L | done | — |
| `215` | React on the server | could | XL | on hold | 206, 209, 212 |
| `218` | Build islands ahead of time | could | S | ready | 209 |
| `219` | Server actions | should | L | done | 211 |
| `220` | `/crombolo/bundle.js` is served on every node | should | S | done | 211 |
| `224` | A route handler's signal is let go once it has answered | should | S | done | 211 |
| `225` | Bundles in the site's code are approved, and an administrator can disable one | should | M | done | 222 |
| `232` | Plain Signal, a magazine demo | could | L | done | 058, 209, 228 |
| `263` | Personalised parts of a shared page | should | L | done | — |
| `264` | Personalised parts in the back office | could | M | done | 263 |
| `443` | Preview as a member of a group | should | M | done | 264 |
| `265` | Deferred parts put together by the CDN | could | S | on hold | 263 |
| `281` | A marked gap in a template | should | S | done | — |
| `284` | A site's public folder | should | M | done | — |
| `285` | An import tells the other nodes what it changed | should | S | done | — |
| `286` | A date is the same on any server | should | S | done | — |
| `287` | A template's element has its name | should | S | done | — |
| `290` | A starter site that shows what the CMS does | should | L | done | — |
| `298` | Site code writes content and handles its events | should | L | done | 187, 206 |
| `371` | Pages served as Markdown | could | M | abandoned | superseded by 450 |
| `449` | A site's public files edited in the back office | could | M | abandoned | superseded by 450 |
| `450` | A content item served as a file | should | L | done | 284, 377, 381 |
| `452` | Tailwind on every site | should | L | done | 260, 337 |
| `455` | Code that reads as it does in a developer's editor | could | M | backlog | 452 |

### Epic P — The command line

What the CLI lacks against [clispec.dev](https://clispec.dev/) is `150`. The
rest are what the Management API can do that a script or an operator cannot,
short of signing in as a person. Pages, blocks and definitions are edited from the
CLI too (Epic Q); `349` surveys what the back office still does that the CLI
cannot, what is left out and why, and how the rest splits into stories.

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `150` | A scriptable CLI | should | L | done | — |
| `151` | People from the command line | should | M | done | — |
| `152` | Operating a running site | should | M | done | — |
| `153` | Media in bulk | should | M | done | — |
| `154` | Redirects as data | could | S | ready | — |
| `155` | Members out and in | could | M | ready | — |
| `156` | The audit log from the command line | could | M | done | — |
| `157` | A docs section on the product site | should | L | done | 150 |
| `158` | A hosting plugin for the CLI | should | S | done | 150 |
| `159` | A site file without its hostnames | should | S | done | 104, 105 |
| `349` | The command line does what the back office does | should | XL | done | — |
| `350` | The command line signs in to the site it changes | should | L | done | — |
| `351` | Personal access tokens for the command line | should | M | done | 350 |
| `352` | Profiles in place of remotes | should | L | done | — |
| `353` | Undoing a change from the command line | should | M | done | 349, 352 |
| `354` | Members from the command line | should | M | done | 349, 350, 352 |
| `355` | Media already in the library | should | M | done | 349, 352, 353 |
| `356` | Users and groups filled in | should | S | done | 349, 350, 352 |
| `357` | Every data type editor from the command line | should | M | done | 349 |
| `358` | Blueprints from the command line | could | S | done | 349 |
| `359` | Background jobs from the command line | could | S | done | 349, 352 |
| `360` | Search and sharing settings from the command line | could | S | done | 349 |
| `361` | Library elements and menus from the command line | could | L | done | 349 |
| `362` | What an extension did, from the command line | could | S | done | 349, 352 |
| `409` | Editing paused over HTTP, for a set time | should | M | done | 152, 351 |

### Epic Q — A site from the command line

A whole working site — schema, content, media, people and access — set up from
an empty folder with the CLI alone, scriptable in CI, never opening the back
office. Most of it is already files or commands; these are the gaps. Content is
declared as content files compiled to a bundle and applied through the
existing import (`163`), not mirrored as imperative commands. A CI job signs in
to a remote with its provider's identity token (`160`), and a remote takes a
bundle short of a whole push, bounded by `CROMBOLO_REMOTE_ACCESS` (`167`).
Where groups and access live (`162`) is still open. Stories `247`–`252` make
the CLI the way a site's definitions are set up and changed, with the schema's
files kept as the committed record nobody has to open.

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `160` | Signing in to a remote from CI | should | M | done | — |
| `161` | Schema files without the raw keys | should | L | done | — |
| `162` | User and member groups as files | should | M | ready | — |
| `163` | Content as code: seed files | should | XL | done | — |
| `164` | The demo sites from seed files | should | L | done | 163 |
| `165` | Moving, sorting and deleting content | could | M | done | — |
| `166` | People and access per environment | should | M | backlog | 162 |
| `167` | Changing a remote site piece by piece | should | M | done | 160 |
| `168` | The dictionary and single media files | could | S | done | — |
| `180` | A working site from an empty directory, from the command line | should | S | done | 163 |
| `240` | Approvals from the command line | should | M | ready | 350, 352 |
| `241` | Bundles managed from the command line | should | L | done | 160, 167 |
| `242` | The Library in content files | could | S | done | — |
| `243` | Form entries from the command line | could | S | ready | — |
| `245` | A bundle installed from a file is kept in the site | should | S | done | 241 |
| `247` | The schema read from the command line | should | M | done | — |
| `248` | Content, media and member types edited from the command line | should | L | done | 247 |
| `249` | Data types edited from the command line | should | M | done | 247 |
| `250` | Renames that keep their content | should | M | done | 248, 249 |
| `251` | Every site definition from the command line | should | L | done | 247 |
| `252` | The files out of sight | should | L | done | 248, 249, 250, 251, 253 |
| `253` | Pages written from the command line | should | XL | done | — |
| `254` | Permissions, sections and events listed | should | M | done | — |
| `255` | Compositions shown and checked | should | M | done | — |
| `256` | Getting started from the command line, and the CLI spec | should | M | done | 252, 253 |
| `257` | The guides written command line first | should | M | done | — |
| `261` | Crombolo on Windows | could | L | on hold | — |
| `341` | A new site opens on a welcome page | should | S | done | 163, 180 |
| `344` | A save the schema files can't take is refused | must | S | done | 021 |
| `364` | A person signed in through a provider reaches the remote | should | M | done | 160 |
| `365` | The remote at `/crombolo`, and a person's exchange with it off | should | S | done | 364 |
| `366` | The actor an exchanged token names is in the history | should | S | done | 364 |
| `367` | An exchanged sign-in never skips a workflow | should | S | done | 364 |
| `368` | A preview link for a rendered page | should | S | done | 364 |
| `369` | A person lets a tool skip a workflow, through their provider | could | S | on hold | 367 |
| `370` | `init` writes a guide for agents | should | S | done | 352 |
| `374` | A hosted site's schema changes land in its code | should | M | done | — |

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

| # | Story | Priority | Size | State | Depends on |
|---|---|---|---|---|---|
| `170` | The same content rules from every entry point | should | L | done | 028, 081, 083 |
| `171` | Published changes reliably reach subscribers | should | XL | done | 170, 044, 045 |
| `172` | An older edit cannot overwrite a newer one | should | M | done | 170, 081 |
| `173` | A supported API for extensions | should | M | done | 062, 063 |
| `174` | Renderers know which published changes they serve | should | L | done | 011, 120 |
| `175` | Published cache growth stays within measured limits | could | L | done | 086, 174 |
| `221` | Kysely as the query layer | should | XL | done | — |
| `230` | No render waits seconds through a burst of publishes | could | M | done | 175 |
| `231` | The local Postgres suite fits the database's connections | could | S | done | — |
| `426` | An update says how many rows it changed | should | S | done | 221 |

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
| `375` | A workspace: pages changed apart from Shared | should | XL | done | — |
| `376` | A workspace holds schema changes | should | XL | done | 375 |
| `377` | A workspace holds components, stylesheets and scripts | should | L | done | 375, 376 |
| `378` | A workspace with code renders in a process of its own | should | L | done | 377 |
| `379` | A workspace is looked at before it is merged | should | M | done | 375 |
| `380` | Merging a workspace into Shared | should | L | done | 375 |
| `381` | Every change is recorded, and every item has its history | should | L | done | 376, 380 |
| `382` | A change that loses data says so, and takes two steps | should | M | done | 376, 380 |
| `383` | A change moves from one site to another | should | L | done | 380, 381 |
| `384` | Workspaces in the back office | should | L | done | 375, 376, 377, 379, 380, 381, 382 |
| `386` | Workspaces and changes from the command line | should | L | done | 378, 379, 380, 381, 383 |
| `387` | A property with a value per environment | should | M | done | 383 |
| `388` | Content and schema that arrive only by a change | should | M | done | 383, 391 |
| `392` | Changes carry languages, the dictionary, blueprints, forms and workflow set-up | could | L | done | 376, 377, 381, 383, 388, 390 |
| `394` | Moving a change through the Management API | should | M | done | 383, 388 |
| `395` | What is live, for an editor where a site is made | should | M | done | 380, 388, 394 |
| `396` | A workspace process that keeps failing is reported | should | M | done | 378 |
| `397` | A publish in a person's own workspace is passed on | should | S | done | 380, 388, 395 |
| `398` | A workspace says whether it is someone's own | should | S | done | 380, 384 |
| `399` | A site bundle staged as a change | should | L | done | 382, 383, 392, 394 |
| `400` | A workspace's life raised as events | could | M | done | 380, 384, 388, 398 |
| `401` | An administrator reads any workspace, when they ask to | should | S | done | 384, 386 |
| `402` | A staged dictionary keeps what the bundle leaves out | must | S | done | 399 |
| `403` | A staged change needing what the site lacks is refused | must | S | done | 383, 399 |
| `404` | A managed user's external login, linked by its directory, and nothing else writes users | must | S | done | 031, 389 |
| `405` | User groups defined from outside the site | should | L | done | 338, 389 |
| `406` | Shared checked as a whole since a change | should | M | done | 381, 383, 386 |
| `407` | A workspace's conflicts in its listing | should | S | done | 384, 400 |
| `408` | A workspace's errors answered for the whole site | should | M | done | 386, 396 |
| `410` | A workspace's address is only ever on its own site | must | S | done | 379 |
| `411` | An unpublish, a move, a reorder and a delete are passed on | should | M | done | 388, 395, 397 |
| `412` | A locked site's refusal says where content is edited | should | S | done | 388 |
| `413` | An approved publish is passed on | should | M | done | 028, 388, 395, 411 |
| `414` | A schedule set in a workspace goes with its change | should | M | done | 395, 397 |
| `415` | A workspace's link is on the site's own address | must | S | done | 379, 410 |
| `416` | A staged change read by the site's editors | should | M | done | 383, 384, 386, 401 |
| `417` | A change that only schedules says so | could | S | done | 411, 414 |
| `418` | A check passes a page that has nothing to render | must | S | done | 386, 406 |
| `420` | Workspaces are on unless turned off | should | M | done | 375, 380 |
| `421` | A change staged after another builds on it | must | S | done | 383, 399, 403 |
| `422` | A large change is taken wherever workspaces are on | should | S | done | 383, 399, 420 |
| `423` | A staged change's schedule is set however it is merged | must | S | done | 395, 414 |
| `425` | A page that arrives by a change takes its place in the order | must | M | done | 411 |
| `428` | Workspace controls beside the Content menu | should | S | done | 384, 419 |
| `430` | A promoted delete goes to the recycle bin | must | M | done | 383, 411 |
| `434` | A change staged after another that made the same page builds on it | should | S | done | 383, 394, 421 |
| `436` | Each workspace makes its own new pages | must | L | done | 375, 376, 383, 434 |
| `390` | A workspace holds media and its files | should | L | done | 375, 385 |
| `447` | Shared answers the workspace routes | should | M | done | 379, 401, 408, 446 |
| `451` | A workspace shared with user groups | should | M | done | 384, 386 |
| `454` | Extensions in a workspace | should | XL | abandoned | superseded by 459 |
| `457` | A staged workspace is taken whole: a file two changes edit keeps its base | must | M | done | 383, 421, 439 |
| `458` | A staged change that conflicts goes back to where it was made | should | L | done | 457 |
| `460` | Who may see a page moves with its changes | should | M | done | 375, 383, 388, 414, 423 |
| `462` | A change to an extension's items waits for the version it was made with | should | M | done | 459 |
| `463` | Answering a page's conflicts keeps what Shared changed without one | must | S | done | 439 |
| `464` | Who may see a page holds up past its merge | should | M | in progress | 400, 403, 418, 460, 465 |
| `465` | A template has the same key on every site | should | M | in progress | 161 |
