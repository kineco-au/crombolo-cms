# Extension threat model

What an installed extension could do to a site, what stops it today, and what
does not. An extension is an npm package with a `crombolo` field in its
`package.json` ([`bundles.md`](bundles.md), Part 2 and Part 3). A site package,
the whole site exported to apply elsewhere, is not an extension: it is the
site's own code and is trusted as the site is. So is what a person with the Code permission writes in the back
office: templates, server actions, and since 0.110.0 routes and middleware, which run in the CMS with
all it holds ([`permissions.md`](permissions.md#what-code-reaches)).

The direction: every extension is untrusted code. It asks for each permission
with a reason, someone grants exactly those, and it then runs, wired by the
CMS, in a process of its own that holds nothing it was not given. The stories
are listed at the end.

## What there is to protect

| Asset | Where it is |
|---|---|
| **Server secrets** | The process environment and `.env`: the secret key, the database URL and password, API client secrets, SMTP and storage credentials |
| **The database** | Every table: content, members, users, audit, sessions, other extensions' tables |
| **The site's files** | `crombolo.config.ts`, `package.json`, `components/`, `schema/`, `.env`, the SQLite file, media |
| **Back-office sessions** | The signed-in user's token, which the Management API accepts for everything that user may do |
| **Members' data and sessions** | Member records, and a member acting through a site route, an action or middleware |
| **The network the server sits in** | Loopback, the private network, a cloud's metadata endpoint |
| **Availability** | The server process, its memory and its event loop |

## Who might attack

- **A malicious extension author**, or one whose package was taken over, publishing a version that does more than it says.
- **An honest extension with a bug**, reaching further than it meant to.
- **A back-office user** who may install extensions, but should not be able to use one to reach more than they could themselves.

## How an extension reaches the site today

| Way in | Runs where | Turned on by |
|---|---|---|
| **Server half**: `crombolo.server`, a `ServerBundle` with routes, events, jobs, forms, media and tables | A Deno process of its own (story 311); in the CMS when the site's config imports it | Its grant (stories 309, 310) |
| **Templates**: a `content: true` extension's `components/` | Copied into the site's `components/`, then imported in-process on every render | The Marketplace install itself, with no consent asked |
| **Described screens** (story 323): data the server half returns | Drawn by the back office's own element; the extension's code stays in its process | Its grant, as its routes |
| **Back-office code** | Nowhere: an extension's own is refused (story 431), and its screens are described | — |
| **Content**: schema, dictionary, content, styles, scripts, public files | Written into the site | The Marketplace install, unless `CROMBOLO_APPLY_BUNDLE_CONTENT` is off |

## Threats

Status: **covered**, **partly** (a gap is named), or **open**.

| # | Threat | Today | Gap |
|---|---|---|---|
| T1 | **Reading server secrets**: `process.env`, `.env`, the secret key | **Covered (311, 312)** for what the CMS starts: its Deno process has no environment and reads only its package, build and data folder | A server half the site imports runs in the CMS |
| T2 | **Going around the API to the database**: opening the SQLite file, importing `@crombolo/data`, `RESET ROLE` out of its own Postgres schema | **Covered (311).** It holds no connection; its queries are run by the CMS on its own tables' connection, one row statement at a time, with `ATTACH`, role changes and `set_config` refused | A server half the site imports holds the CMS's connection |
| T3 | **Calling the host API beyond its permissions** | **Covered (309).** Every capability call is checked against the grant row | — |
| T4 | **Turning itself on, or widening its permissions in an upgrade, without consent** | **Covered (309, 310).** It runs only while its grant covers what its installed version asks for | — |
| T5 | **Writing the site's files**: config, `package.json`, `.env`, components | **Covered (306, 311, 312).** An extension's payload may not carry `code/`, `components/` or value migrations; its process may write only its data folder | Components an install copied before 312 stay in the site, as its own; `bundle list` names them |
| T6 | **Running code through templates**: on the server, or as script in the visitor's browser, which shares the back office's origin | **Covered (312, 330, 336).** An extension's components render in its own process, only with `templates` granted, and their HTML, and the inputs it draws in the site's forms (750), is held to the Sanitizer API's safe baseline: no script, event handler or `javascript:` URL reaches the page. A site package's templates are code: installing one needs "Install code on this site" and a site that installs code while it runs | A person with the Code permission may still change the site's templates, actions, routes and middleware in the back office unless `CROMBOLO_CODE=locked` is set (337, 391, 767, 770). They run in the CMS, confined by nothing |
| T7 | **Outbound requests and SSRF** from the server | **Covered (311, 312)**: Deno allows only the hosts its grant names, and the host's `fetch` adds the address rule (story 301) | — |
| T8 | **Screens misusing the user's session**: calling the Management API as them, sending data anywhere | **Covered (313, 323, 431).** No extension's code runs in the back office: its screens are described (323), drawn by the back office from data, every string as text, and its own back-office code is refused (431). The back office's content security policy lets its pages reach the site and the host, and nothing else | — |
| T9 | **Screens of an extension that is off or ungranted** | **Covered (309).** Their manifests are hidden and their files not served | — |
| T10 | **Acting as a member beyond what was granted** (`member.delegate`), or for a back-office user beyond what they hold (`user.delegate`) | **Covered (309, 325).** Checked on every call; under `user.delegate` the API holds it to the person's own rights, and installing or granting extensions, a remote, and users and groups are refused for anyone | — |
| T11 | **One extension reading another's data** | **Covered (311).** Separate processes, separate channels, and each one's queries run on its own tables' connection | — |
| T12 | **Code at install time**: lifecycle scripts, migrations, a check that imports | **Covered.** `bun add --ignore-scripts`; story 300: a check imports nothing, and migrations are code | — |
| T13 | **A swapped package**: a version that changed between listing and install, or a registry serving something else | **Covered.** The landed manifest is checked again and removed when it differs. The lockfile pins the hash. Where a host installs (824), nothing is granted until the version, its integrity and what it asks for are those agreed to. Signing is available (story 060) | Signing is optional by default |
| T14 | **Denial of service**: a busy loop, unbounded memory, a crash | **Covered (311)**, but for CPU. A crash or a hang ends its process and its calls, which time out; a 256 MB heap | A busy loop uses a core until its call times out and the process is stopped |
| T15 | **A site package dressed as an extension**, from a registry | **Covered (306).** A site package says what it is, and is never installed from a registry | — |
| T16 | **A site bundle overwritten** on disk, in an artifact store or in transit, or an older one put back | **Covered (316).** In production a site bundle applies only when a key or CI build the site trusts signed it, and never an older version from the same signer without `--allow-downgrade` | Outside production it applies, with a warning |
| T17 | **Running code it fetched after install**: saving a module to load, or running text with `eval` or `new Function` | **Covered (435).** No `--allow-write`, and no read of its data folder: it keeps files through the host. V8's `--disallow-code-generation-from-strings`. Its build refuses an `import()` of a module named at run time in its own code | — |
| T18 | **Script in a file it puts in the site's `public/`**, served from the back office's origin | **Covered (435).** An extension's HTML, SVG or XML in `public/` is refused at check and install, by name; any such file in `public/`, the site's own too, is served with `content-security-policy: sandbox` | — |
| T19 | **Script in rich text it saves**, which renders unclean on the back office's origin | **Covered (435).** Rich text written through `bundle.api` is held to the safe baseline (330) before it is stored; the answer names what was removed. An editor's own rich text is theirs | — |
| T20 | **A change that skips the way the site's changes are made**: a write with nobody behind it, or one landing in Main on a site that takes changes in workspaces | **Covered (459).** No jobs, schedules or content event handlers; its writes through `api` carry the person's workspace and meet the API's rules for it; a `web` node refuses its writes to the site's content | Its own tables hold visitors' data live, never in a workspace, as members and form entries are |
| T21 | **An extension claiming the site's addresses**: a route over a page or another's path, or test entries from a preview among real ones | **Covered (459).** Public routes answer only under its declared root, a path install refuses where a page, a site route or another extension answers, and a route of the site's saved later is refused there (767); on a workspace's address a visitor's write is refused (409) | — |
| T22 | **Misusing a form of the site's**: an input that sends the answers elsewhere or answers another field; a check that lets anything through by failing | **Covered (750).** Its input is held to the baseline and to its own field's name, with no form, `formaction` or `form` in it. An answer it does not say yes to, in five seconds, is refused, and a form whose field cannot be asked takes no post. It is asked of its own field's answer alone | — |
| T23 | **What an action hands it**: answers sent on, or e-mails sent as the site | **Partly (750).** It is given what the site's action passes, sensitive answers only where asked for and a password never, and its `fetch` reaches its granted origins alone | `sendEmail` goes through the site's provider to any address, with no permission of its own; it is there only in a function the site's own code calls |

## What process isolation does and does not stop

The chosen design is a process per extension, run under Deno, whose
permissions the runtime enforces path by path and host by host on macOS, Linux
and Windows alike (D1). The CMS starts it with no environment, no database
credentials, read access to its own package only, write access to its own data
folder only, and network access to its declared origins only. Each call to the
site goes over a channel the CMS checks against the grant.

| Threat | Stopped | Not stopped |
|---|---|---|
| T1 secrets | No environment, and no read access outside its own package, so `.env` is out of reach | — |
| T2 database | No connection or credentials, and the SQLite file is outside what it may read. Its own tables come through the channel, on a connection that reaches only them | — |
| T3, T4, T10 | Every call is checked against the grant row, which records the version and the permissions | — |
| T6 templates | An extension's templates render in its own process, not the CMS's | — |
| T7 outbound | Deno allows only the declared origins, and the host's `fetch` adds the address rule | — |
| T11 | **One extension reading another's data** | **Covered (311).** Separate processes, separate channels, and each one's queries run on its own tables' connection | — |
| T14 | **Denial of service**: a busy loop, unbounded memory, a crash | **Covered (311)**, but for CPU. A crash or a hang ends its process and its calls, which time out; a 256 MB heap | A busy loop uses a core until its call times out and the process is stopped |

What Deno's permissions do not cover is a flaw in Deno itself. Its permission
system has had escape bugs, so the Deno version is pinned and kept current as a
security dependency. Stories 311 and 312 confine a server half the CMS starts
and its components; a server half the site imports never is. `tests/extension-isolation.test.ts` has a test for each row
above ([`extensions.md`](extensions.md)).

## Permissions an extension asks for

Every permission is declared in the manifest with a reason, which the install
shows beside it. A permission given without a reason is refused. A version that
asks for more, or for different ones, is off until someone grants them again.

```json
"crombolo": {
  "id": "redirects",
  "schemaVersion": 6,
  "permissions": {
    "redirects.read": "Lists the rules you have added",
    "redirects.write": "Saves the rules you add or change",
    "content.read": "Shows the page each rule sends people to"
  }
}
```

The catalogue is in story 308, and once built in [`bundles.md`](bundles.md),
"Permissions". Every area asks read and write separately: content, media,
members, form definitions and entries, the dictionary, content types, webhooks,
workflows, redirects and sign-in providers, with users read only. Besides the areas:
- `http.outbound`, with its origins;
- `routes.public`, under the root it declares (459);
- `member.delegate`;
- `user.delegate`, to act for the person using it across every area, from 325;
  without it, an extension acts as itself;
- `templates`, from 312.

`backoffice.code`, from 320, is retired (431), and `events.content` (459).

What needs no permission is the extension's own: its log, its own tables, and
the section it declares, and its described screens.

Never offered, whatever is asked: the server's settings and secrets, the
site's files, writing back-office users or groups, installing or granting
extensions (`extensions.install`, `extensions.grant`, refused by name), and the
Management API as the CMS.

What they add up to is one of two levels (story 324): Limited and Acts as you
(`user.delegate`). Acts as you is an administrator's to grant, and only for a package
someone vouched for. Unrestricted, for back-office code, went with it (story 431).

## Stories

| Story | Covers |
|---|---|
| 306 | A site package says what it is: marked, named apart from extensions, refused from a registry; an extension carries no `code/` (T5, T15) |
| 308 | The permission manifest: each permission with a reason, the area permissions, `http.outbound` origins |
| 309 | A grant is what lets an extension run: the version and permissions granted, checked on every call (T3, T4, T9, T10) |
| 310 | An installed, granted extension runs without wiring; its options come from the config and the back office |
| 311 | A Deno process per extension, confined by Deno's permissions (T1, T2, T7, T11, T14) |
| 312 | An extension's components stay in its package and render in its own process; it writes none of the site's code (T5, T6) |
| 313 | The back office's content security policy names only the origins extensions declared (T8) |
| 320 | An extension's back-office code is asked for, granted under a warning, built, and served only from its build (T8) |
| 324 | The install panel says the level and the four groups; an administrator grants the upper two, for a vouched package (T8) |
| 330 | An extension's rendered components carry no script, by the HTML Sanitizer API's safe baseline (T6) |
| 325 | `user.delegate`: an extension acts for the person using it, recorded against them, never installing, granting or changing users (T10) |
| 323 | An extension's screens are described by its server half and drawn by the back office, so none of its code runs in the page (T8) |
| 431 | An extension's own back-office code is refused and Unrestricted retired; the site's own back-office code is the site's (T8) |
| 435 | An extension runs only what was installed, and writes no script into the site (T17, T18, T19) |
| 316 | A site bundle is applied only from a key or CI build the site trusts (T16) |
| 750 | An extension's fields and functions for the site's forms: an input held to its field, a check that fails closed (T6, T22, T23) |
| 459 | An extension owns one root of the site and runs on every node; no headless work, its writes in the person's workspace (T20, T21) |

Story 303 is absorbed by 306 and 312, and 307 was published into them.

## Decisions (2026-11-09)

- **D1, confinement beyond the process:** each extension runs under Deno, and
  the CMS stays on Bun. Deno's runtime permissions confine the process's files and
  network on every platform, with no Docker and no OS tools. Deno comes through
  npm with the CMS.
  - First decided as an OS sandbox (bubblewrap, `sandbox-exec`). That was dropped
    because the CMS must run locally without them.
  - Moving the whole CMS to Deno was rejected: its permissions are per process,
    so they would not separate extensions from the CMS. Story 311 has the
    reasoning.
- **D2, an extension's templates** stay in its package and render in its
  process. A site page embeds one by name and gets HTML back, with the page's
  content passed as data. They are never copied into the site's `components/`.
- **D3, one process per extension:** started when first needed, restarted
  after a crash, and isolated from other extensions too.
- **D4, an extension's options:** both. The manifest declares a settings
  schema. `crombolo.config.ts` may set values, plain data under `extensions`,
  which locks them. The back office edits the rest.

## Decisions (2026-11-11): the screens

Story 431 (2026-11-26) took the rest of the way: no extension ships back-office code,
so D5's only unconfined code is the site's own, and D7 has two levels.

The process confines the server half; a screen granted `backoffice.code` still runs in
the back-office page with the user's session, so it can call the Management API as an
administrator, install another package and grant itself the rest. The decisions, each with
its story:

- **D5, an extension never holds the user's authority.** It acts as itself, for the user,
  through the CMS, and every call is checked against its grant and the user's own
  permissions and audited as "Redirects, for Adam". The only unconfined code is code
  committed to the site's repository, or an extension an administrator has knowingly made
  Unrestricted.
- **D6, screens are described, not shipped** (story 323): the server half returns a screen
  as data from a small catalogue, the host renders it with its own components, and no
  markup or script of the extension's reaches the page. A described screen needs no
  permission. Redirects and Entra port first (story 329).
- **D7, three levels, computed from the permissions** (story 324): Limited, Acts as you
  (`user.delegate`, story 325) and Unrestricted (`backoffice.code`). Administrators grant
  the upper two, with provenance required; a host may confine Unrestricted to the config.
  Installing and granting extensions, and writing users and groups, are never offered at
  any level.
- **D8, an extension is not a dependency of the site** (story 326): its own root, its own
  lockfile, nothing in the site's.
- **D9, trying an extension is install, grant, watch, remove:** install is inert, the grant
  is the one decision, the activity view shows everything it did (story 327), and removal
  leaves nothing (story 328).
- **D10, templates carry no script** (story 330), since the back office shares the site's
  origin.
- **Later:** request-time behaviour on named paths with a budget (story 331); a framed tier
  for a property editor that must be custom code without the session, when a real
  extension asks for it.
