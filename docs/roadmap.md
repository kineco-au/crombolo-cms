# Roadmap

Where the project stands, what comes next, the risks it carries, and where it departs
from Umbraco on purpose. The work itself is in [`stories/`](stories/README.md), one story
per deliverable with its own acceptance criteria; what each release changed is in
[`release-notes.md`](release-notes.md); ideas not yet decided on are in
[`proposals/`](proposals/README.md). A story is done when it works in the actual back
office, green on SQLite and Postgres, never when an endpoint merely returns 200.

## Where it stands

December 2026, release 0.99. Some 460 stories are done, across epics A to V
([`completed.md`](stories/completed.md)). What a site gets is in
[`features.md`](features.md), and how it fits together in
[`overview.md`](overview.md) and [`architecture.md`](architecture.md). In short:

- **An Umbraco-like back office,** built from Umbraco's client and served whole, against
  508 of the Management API's 513 operations ([`api-coverage.md`](api-coverage.md)), on
  Bun with SQLite or Postgres.
- **A site is code.** Types, data types, templates and settings are TypeScript files in
  the site's repo, promoted dev → test → production as code is, with value migrations
  and an upgrade check that refuses until the data is ready
  ([`schema-as-code.md`](schema-as-code.md),
  [`packaging-and-upgrades.md`](packaging-and-upgrades.md)).
- **Headless or rendered:** the Delivery API, a Next.js integration and a single-page
  front end, or templates with islands rendered by Crombolo itself.
- **Workspaces** carry changes to pages, types and code apart from what is live, merged
  with approvals ([`workspaces.md`](workspaces.md)).
- **A site from the command line:** `crombolo` builds, moves and runs a site, here or on
  another one through the remote protocol.
- **Extensions and bundles** with their publisher named and their permissions asked
  ([`extensions.md`](extensions.md)).
- **Commerce,** opt-in: products from a platform, Shopify first, with the platform's
  checkout ([`commerce.md`](commerce.md)).

## What comes next

**1.0** is next: analytics (`602`, `625`, `626`), search through Typesense (`596`) and translation through a
service (`600`), the move to Umbraco 19 (`277`), a written promise of what 1.x keeps (`618`) and
a security test by somebody outside (`622`). Its stories and their order are in
[`stories/README.md`](stories/README.md#release-10), and `624` is the release itself.

The board ([`stories/README.md`](stories/README.md)) is the one place that ranks the work.
All of it, 1.0 included, is grouped here by what it is for:

- **Commerce:** a front end built apart showing a customer's account (`610`).
- **The back office:** Umbraco 19's client (`277`), then shared Library elements in
  block editors (`272`); Crombolo's own screens made accessible (`275`); who else is
  editing a page (`274`).
- **Rendering:** streaming and Suspense (`212`); Image, Link and Script components
  (`213`); islands built ahead of time (`218`); pages only an app renders (`217`);
  server actions in the back office (`645`), and sites moving theirs into `components/` (`646`).
- **Running at scale:** several API nodes behind one load balancer (`185`); reads from a
  Postgres replica (`121`); version cleanup on a big site (`082`); file storage for
  server bundles (`188`).
- **Extensions:** reviewed publishers (`061`), a typed SDK (`315`), and an extension
  intercepting the paths it names (`331`).
- **People and environments:** user and member groups as files (`162`), then people and
  access per environment (`166`); cloning an environment, anonymised (`100`).
- **Smaller:** form entries deleted on a schedule (`092`); problem details as Umbraco
  gives them (`084`); redirects as data (`154`); a big site's content checked by the
  compiler (`512`).
- **Waiting on others:** TypeScript 7.1 (`373`) on its stable release; Windows (`333`,
  `363`, `261`) on a machine to try it on.
- **On hold:** importing a WordPress site (`073`), blogging (`142`–`144`), React on the
  server (`215`), parts put together by the CDN (`265`), and a tool skipping a workflow
  (`369`). Each says why.

Importing an Umbraco site, its content, media and members, is not part of this
repository: the importer is a product of its own (story `279`), and so is exporting an
Umbraco Commerce catalogue, which writes the catalogue file `crombolo commerce stock`
reads.

## Deliberate divergence, not gaps

Listed so they are not mistaken for gaps:

- The **install wizard** (3 operations) and the **upgrade endpoints** (2) answer 501 on
  purpose; `crombolo init`, schema-as-code and `crombolo upgrade` replace them. A
  self-hosted site is set up from environment variables, or from the browser's "Set up
  your new site" screen guarded by `CROMBOLO_SETUP_CODE` (story `080`,
  [`operations.md`](operations.md)).
- **Media has verbs** (story `088`). Umbraco has none, so its Media section alone lets a
  group change everything in it. Crombolo asks for `Crombolo.Media.Read` to open media
  and `Crombolo.Media.Update` to change it, and **turning URL tracking on or off** needs
  the Settings section, where Umbraco asks only for Content. Each such operation is
  listed with its reason in `AUTHORIZATION_DIVERGENCES`
  (`packages/api-management/src/divergences.ts`).
- **The places under Content are grants and addresses of their own** (story `385`).
  Umbraco has a Media section, and keeps types, templates and files in Settings.
  Crombolo puts Pages, Media, Library, Translation, Structure and Code under Content, at
  `section/content/...`, each a grant a group holds on top of Content, which every one
  of them needs; forms are designed in Code and their entries reviewed in the Inbox
  (story `542`). Settings opens none of them. A group holding a place without Content is
  refused.
- **One template per type, written in TypeScript** (stories `496`–`509`), not Razor; the
  template query builder writes TypeScript against the render model (story `021`).
- **Telemetry** is fixed at Minimal and cannot be raised: nothing is collected or sent.
  **Profiling** is off and cannot be switched on: there is no profiler. **Help** pages
  are an empty list: Umbraco relays them from our.umbraco.com
  ([`diagnostics.md`](diagnostics.md)).
- `coverage:api` lists each operation still answering 501 as a deliberate divergence,
  with its reason, or by the story that builds it ([`api-coverage.md`](api-coverage.md)).
- **Segments** round-trip but no provider ships, so personalisation is inert, exactly
  Umbraco's behaviour without a package.
- **The database is Crombolo's own,** in snake_case: an Umbraco database is brought
  across by an importer, never opened in place. **Every save is a version** (Umbraco
  versions only on publish), and **rollback appends**.
- **`POST /member` takes no `password`** for a member who will only sign in through an
  identity provider (story `035`). The served contract marks it optional; `OpenApi.json`
  itself stays Umbraco's, and each such difference is listed with its reason in
  `packages/contracts/src/overrides.ts`.
- **Load balancing** goes through `cache_instruction` polling rather than Umbraco's
  distributed cache, and tokens are hashed database references, so there are no
  data-protection keys to share.

## Risks

**Keeping pace with Umbraco's client.** The back office is Umbraco's, vendored at a
release (18.2.0 today, in `@crombolo/backoffice-dist`), and each new major moves the
contract and the client under it. *Mitigation:* the contract's types are generated, so
drift is a compile error; every response is validated against its schema in test mode;
the move to 19 is a story of its own (`277`), not a dependency bump.

**Contract fidelity.** 513 operations, and the client fails in hard-to-diagnose ways on
small shape mismatches. *Mitigation:* as above, and the browser suite drives the real
back office in CI before a release.

**Reference-token semantics.** The client must never be made to call `validateToken()`
per request: it revokes the previous reference token and the back office signs itself
out at random. The token store keeps Umbraco's rotation semantics.

**A platform's API moving under the shop.** Shopify serves each API version for a year.
*Mitigation:* the connector pins a version, says at start when Shopify no longer serves
it, and each release moves it on at least once a year ([`commerce.md`](commerce.md)).
Its writer, `crombolo commerce stock`, has been run against a store, and the recordings its
reader is tested with come from one.

**Third-party code in a site.** An extension runs with the editor's session.
*Mitigation:* every extension names its publisher (story `060`) and asks for the
permissions it uses, is checked at install for what it may not use, and reviewed
publishers (`061`) are still to come ([`extension-threat-model.md`](extension-threat-model.md)).

### Resolved

- **The login SPA is not on npm:** Crombolo serves its own sign-in page against the same
  token endpoints ([`backoffice-hosting.md`](backoffice-hosting.md)).
- **npm ships a client that does not run as it is:** `bun build` reconstitutes it, and
  Monaco's web workers are built apart (stories `001`, `002`); build-time files are
  pruned from the served tree.
- **SQLite write concurrency:** WAL and a single writer on SQLite, advisory locks on
  Postgres, behind one lock; load-tested in story `081`, and every release runs the load
  tests on both ([`architecture.md`](architecture.md)).
