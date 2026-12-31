# Feature inventory

Derived from the Umbraco 18 repo: the 428-path Management API surface, the
`src/` project set, and the backoffice's shipped extension manifests.

Endpoint-group sizes below come from `contracts/OpenApi.json` (path counts):
`tree` 57, `item` 43, `user` 32, `document` 28, `recycle-bin` 27, `element` 21,
`document-type` 20, `media-type` 17, `media` 15, `member-type` 15, `data-type` 12,
`document-blueprint` 8, `log-viewer` 7, `member` 7, `partial-view` 7,
`package` 6, `dictionary`/`script`/`server`/`stylesheet`/`template`/`webhook` 5 each,
`filter` 4, `document-version` 4, `element-version` 4, `security` 4, and a long
tail of 1–3 each.

---

## Must have — core CMS

### Boot & install
- Install wizard (`install`), upgrade/state (`upgrade`), `server/status|information|configuration`
- Schema creation and migration-state tracking (Umbraco: `umbracoKeyValue` + migration locks)
- Write locks around content-tree mutation (SQLite single-writer queue; Postgres advisory locks): every content write takes its tree's lock, a busy wait answers 503 with Retry-After, load-tested on both dialects (story `081`)

### Auth & security
- OAuth 2.0 authorization-code + PKCE server issuing **reference tokens**, stored
  in `__Host-`-prefixed HTTP-only cookies and redacted from JSON bodies (Umbraco
  v17+ behaviour; the client sends `credentials: include`)
- Backoffice login/logout, token refresh and revocation, password reset, invite acceptance
- `security/back-office/graphics/*` — logo/background images the login shell references
- A site as a remote (story `107`, [`remote-protocol.md`](remote-protocol.md)): device sign-in for the CLI, pulls and pushes of whole-site files as jobs, approval of protected pushes, media by reference, and a conformance suite
- A person's own agent on the site over MCP (story `643`, [`mcp.md`](mcp.md)): `crombolo mcp` on stdio, and `/crombolo/mcp` for agents on the web, signed in by OAuth with PKCE and allowed by the person with what it may do; the site's commands as tools, marked so the agent's app asks before what can't be undone
- Two-factor sign-in with an authenticator app and recovery codes, for users and members; administrators can turn it off for someone (story `032`, [`operations.md`](operations.md#two-factor-sign-in))

### Users & user groups
- User CRUD, invite, enable/disable/unlock, avatar, `user/current` + resolved permissions
- User groups: granular permissions, allowed sections, content/media start nodes, languages
- Group owners (story 302): only an administrator creates, changes or deletes a group; it
  may name other groups, itself included, as owners, whose members choose who is in it.
  This is stricter than Umbraco, where the Users section manages groups
- `user-data`, current-user configuration

### Content types (Umbraco's document types)
- CRUD; alias, icon, description; folders and tree organisation
- Property types and property groups (tabs/groups) with sort order
- Composition/inheritance, allowed child types, allowed-at-root
- Variance flags: culture-variant and segment-variant, at type *and* property level
- Allowed templates + default template; **element types**; list-view configuration

### Data types & property editors
- Data type CRUD + folders, configuration values, references/usage
- Server-side value storage, validation and conversion for the core property editors:
  TextBox, TextArea, RichText, Numeric, Toggle, DateTime, Dropdown, Radio/Checkbox
  list, ColorPicker, EyeDropper, Slider, Tags, Label, ContentPicker,
  MultiNodeTreePicker, MediaPicker3 and its single one, MemberPicker, MultiUrlPicker and its single one, ImageCropper,
  UploadField, MarkdownEditor, CodeEditor, EmailAddress, BlockList, BlockGrid
  (exact alias set confirmed against the client's manifests during story `004`)

### Documents (pages)
- Tree (`children`/`root`/`ancestors`), item lookups, collection/list view
- Create, update, validate, delete; move, copy, sort
- **Publish/unpublish per culture**, publish-with-descendants, and a workspace published at a time, with a time to unpublish what it put up
- Draft vs published storage; **version history, rollback, `preventCleanup`**, version cleanup
- **A History tab** on each page and Library item (story `592`): every version with what it
  changed in each language, what is live where, the events that made no version and the saves
  cleanup removed, a published workspace as one entry with the comments it kept (story `714`); any
  two versions compared word by word; restored as a draft whole, in one
  language, or property by property. Cleanup keeps every version ever live, approved or named
  by a change
- Recycle bin (trash/restore/empty)
- Domains and culture hostnames; public access (protect by member group/login)
- Blueprints (content templates), notification subscriptions, audit log, references/usage
- Where a site names its live site, the live site's pages as published there, read-only, on
  the back office's live side: tree, values as text, when and in which change each went
  live, its history, and whether this side holds a newer version (story `546`,
  [`backoffice-hosting.md`](backoffice-hosting.md#the-two-sides))
- The `Umb-Notifications` response header convention. Umbraco has **no** ETag/If-Match
  anywhere; crombolo adds one for pages only, sent by its own backoffice entry point, so an
  older copy cannot overwrite a newer one (`api-contract.md`, story 172)

### Templates & static files
- Templates (views) CRUD with master-template chain; partial views; stylesheets; scripts
- File-tree endpoints for each, over the site's `components/`, `css/` and `scripts/`

### Rendering
- Published-content cache (published only), invalidated via publish notifications
- URL-segment generation, hierarchical routing, culture/domain routing, URL aliases
- TSX template execution with an Umbraco-shaped model: `value()`, `children`,
  `ancestors`, `parent`, culture fallback
- Async components: templates, layouts and components may await, within a render
  deadline and with a `signal` for cancelling their work
- Preview (render drafts for an authenticated editor); `NotFound`, `NoNodes`, maintenance pages
- Search & sharing: the `seoFields` composition, `<SeoHead>`, `/sitemap.xml`, `/robots.txt`,
  a chosen not-found page, `umbracoRedirect` and `umbracoNaviHide` ([`seo.md`](seo.md))

### Media & media types
- Media type CRUD; media tree and collection; temporary-file upload → media creation
- Media by language: a media type can give each language its own name, file, alternative text and crops, an item picked
  once and shown in the page's; where one is missing, the default language's or nothing (story `581`,
  [`data-model.md`](data-model.md#media-by-language)). Replacing a file deletes the old one, even where history names it
- File-storage abstraction (local disk first); image resize/crop URLs; focal point
- Where a site names its live site, the live site's media, read-only, on the back office's
  live side, media made there marked so (story `546`,
  [`backoffice-hosting.md`](backoffice-hosting.md#the-two-sides))

### Members (federated)
- Member types, member groups, member CRUD and search in the backoffice; where a site names its live site, Members is on the back office's live side, beside a switcher between the two sites (story `545`, [`backoffice-hosting.md`](backoffice-hosting.md#the-two-sides))
- Signing in through external identity providers (OpenID Connect), members and backoffice users configured separately: `entra()`, `awsIdentityCenter()`, `oidc()`, with auto-linking and groups that follow a claim (story `031`); `@crombolo/entra` edits an Entra sign-in's settings from the backoffice (story `033`)
- Front-end member authentication (login/logout/register), password hashing
- **External identity providers** (OIDC/OAuth) with linked external-login records and auto-link rules
- Public-access enforcement in the rendering pipeline

### Localisation
- Languages/cultures CRUD, default and fallback language
- Dictionary items (tree + CRUD); backoffice UI localisation files served to the client

### Cross-cutting
- Relations and relation types: Umbraco's nine, read-only, their relations derived from the values and the recycle bin rather than stored; the bins' "referenced by" warnings; tags; redirect management — the URL tracker, rules declared in code, and a Settings screen for the ones an administrator writes ([`bundles.md`](bundles.md))
- Backoffice search over every text property, not only names: `search/indexes`, `search/search`, `filter` over FTS5/`tsvector` ([`search.md`](search.md))
- Site search for visitors over published pages, per culture, weighted per property in `schema/`, members-only pages left out, narrowed by type, tag and date (story `588`): `search()` for components, `GET delivery/api/v2/search`, and a results page in the starter template (story `140`); Umbraco leaves this to Examine and code
- Analytics: a site's tool, Plausible or Google Analytics (story `625`), set up in Settings and loaded on every published page once the visitor agrees; each page's views, visitors, sources and devices on its Analytics tab, and the top pages in Insights (story `602`, [`analytics.md`](analytics.md)); a Next.js or single-page front end places the same script through the Delivery API (story `626`)
- What visitors search for, and what found nothing, in Insights, with nothing kept of who searched (story `603`, [`search.md`](search.md#what-visitors-search-for))
- A demo site in two languages, `demo/crombolo`, which uses blocks, the Library, menus, the dictionary, site settings, search, forms and tags together, with Spanish at a path that works on any hostname (story `290`)
- Navigation menus built in the Library: pages, media and addresses dragged into order and nested, named by an alias, read with `menu('main')` in a template and `GET delivery/api/v2/menus/main`; a renamed page follows and an unpublished one drops out; the starter template's header uses one (story `141`, [`rendering.md`](rendering.md#menus))
- Audit log: every backoffice change, sign-in and failed sign-in, and what the command line and scheduled publishing changed — who, what, when, from where — read on an item's Info tab and on a Settings dashboard, aged out after a configurable period ([`audit-log.md`](audit-log.md))
- Package manifest discovery (`manifest/*`) so installed npm extensions and the core manifest reach the client ([`bundles.md`](bundles.md))
- Bundles: exporting a slice of the site — schema, files, content, media — as a zip, and installable bundles added as npm dependencies. A bundle may carry server endpoints too, which the site opts into by importing them ([`bundles.md`](bundles.md))
- Comments on a page and its fields, with mentions, kept with the workspace they were written in ([`comments.md`](comments.md))
- Translation: which languages of a page are behind their source and by what, pages and dictionary items sent out as XLIFF files or to a translation service such as DeepL, and what comes back reviewed in a workspace ([`translation.md`](translation.md))
- Server actions: a form, or an island, posting to a function in `components/actions/`, which changes with the views that use it on every node and travels in every bundle (stories `219`, `644`, [`actions.md`](actions.md)); listed in Components with the templates using each, edited with Code in Main or in a workspace, whose site posts to its own copy, and shown apart in a change (stories `645`, `722`–`724`); an operation or a whole action wrapped in `interceptable` is performed only on the live site, its writes elsewhere kept for the tester's visit alone (stories `725`–`728`, `733`, `734`)
- Route handlers: the site's own endpoints, in `components/routes/`, which change on every node as they are saved; listed in Components with an extension's, saying who may call each and what it turns off (stories `211`, `767`, [`rendering.md`](rendering.md#route-handlers))
- Middleware: the site's own code around its pages, by stage, in its config or in `components/middleware/`, which changes on every node as it is saved; listed in Components in the order it runs, and turned off and on there or from the command line, on a locked site too; a workspace runs its own (stories `210`, `770`, `771`, [`rendering.md`](rendering.md#middleware-kept-with-the-components))
- Code that runs once the visitor has their answer, `after()`, in an action, a route or middleware; what is lost is logged and counted (story `772`, [`rendering.md`](rendering.md#after-the-answer-is-sent))
- Approval before publishing: workflows as graphs of stages approved by user groups, kept in `components/workflows/` and drawn in a Workflows section ([`workflows.md`](workflows.md)); Umbraco Workflow is a paid add-on
- Background jobs: version cleanup, scheduled publishing, temp-file cleanup, log scrubbing
- Notification/event bus decoupling publishing, caching, indexing and webhooks

---

## Could have — high value, after core

- **Delivery API** (`/crombolo/delivery/api/v2/**`, and Umbraco's `/umbraco/delivery/api/v2/**`) — built: content and media,
  API key, members-only pages, member sign-in and calls from apps on other origins
  previewing drafts in an app from the backoffice's Preview button, and clicking them to edit
  ([`delivery-api.md`](delivery-api.md)); cache headers, ETags and purge tags for
  pages, the API and media, set per site, type, page or media item
  ([`operations.md`](operations.md), "Behind a CDN")
- **ModelsBuilder equivalent**: a TSX template is typed from its type's own file,
  `PageProps<typeof article>`, so it is type-safe end to end
  ([`rendering.md`](rendering.md), "Typed pages"); `crombolo generate --delivery` types
  the Delivery API's JSON for an app using `@crombolo/delivery-client`
  ([`delivery-api.md`](delivery-api.md), story `052`)
- SignalR-compatible server-events channel (the client peer-depends on
  `@microsoft/signalr`) for live tree refresh and user notifications — built:
  `/umbraco/serverEventHub` speaks enough of the hub protocol to hold the connection and
  broadcast content events
- Log viewer (story `040`, built); health checks, honest telemetry and profiling
  answers, troubleshooting and the upgrade check — built, story `047`
  ([`diagnostics.md`](diagnostics.md))
- Webhooks (events → HTTP), kept with the site's files or in the environment, delivered once per cluster with retries and a delivery log; bundles handle the same events ([`webhooks.md`](webhooks.md))
- Content segments (A/B, personalisation) — a deliberate divergence, see
  [`roadmap.md`](roadmap.md); dynamic root pickers — built, story `048`
- oEmbed proxy — built; `help` and `news-dashboard` answer an honest empty list —
  built, story `048`; document JSON Patch, `is-used`, object types and the
  static-file picker — built, story `048` ([`api-coverage.md`](api-coverage.md))
- Email sending (invites, resets, a site's own code, content notifications) — built, story `045`
- Bulk actions, tree drag-and-drop refinements
- Multi-server operation — built: roles, and cache instructions that Postgres
  delivers as they are committed, with polling as the fallback
  ([`operations.md`](operations.md))
- Postgres tuning: pooling is built (`poolSize`); read replicas are story `121`
- **Commerce** — built, Epic V: a site names its platform (Shopify, or the sample), and
  pages pick its products, read their prices, list and search them, fill its cart, and
  sign customers in, with the checkout the platform's ([`commerce.md`](commerce.md))

---

## Out of scope for now

- Compatibility with Umbraco's own package ecosystem; Razor and AngularJS-era
  compatibility. Backoffice extensions of our own are npm dependencies
  ([`bundles.md`](bundles.md)); an Umbraco package does not install here
- ModelsBuilder DLLs, Examine/Lucene, ImageSharp
- Umbraco Cloud/Deploy
- Commerce beyond a connected shop: subscriptions, business price lists, a store per
  region, point of sale. Selling through a platform such as Shopify is built
  ([`commerce.md`](commerce.md))
- Umbraco Forms as an add-on: form building is in core instead, with definitions
  as files ([`forms.md`](forms.md)), choices from a source included (story `090`),
  and an action's e-mails drawn by TSX templates, with sensitive answers sent only
  where the call says so (stories `091`, `746`); what is left is story `092`
- SQL Server
- Opening an existing Umbraco database in place
