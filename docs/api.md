# The supported API

What a site, a bundle's author and a host may depend on across releases, and
what they may not (story 173).

## The entry points, one package

Everything supported comes from `@crombolo/crombolo`, split by who is using it:

| Entry point | For | What is in it |
| --- | --- | --- |
| `@crombolo/crombolo` | a site | `defineConfig`, `crombolo()`, `cromboloServer()` and `ServerHandle`; the site's own tables (`defineSiteTables`, `TablesDatabase`, `ShapeDatabase`, `SiteTables`, `SiteStep`, `SqlStep`, `AnonymiseRules`, story 189); the presets for identity providers, e-mail and media stores; the view API (`Blocks`, `Extension` for an extension's component (story 312), `Form`, `Island`, `SeoHead`, `AntiforgeryMeta`, `search`, `usePage` and their types); the analytics provider's contract and its conformance check (`AnalyticsProvider`, `analyticsConformance`, story 602, [`analytics.md`](analytics.md)); the commerce connector's contract, its conformance checks, the product, cart and customer types, and the catalogue a shop is stocked from (`defineCatalogue`, Epic V, [`commerce.md`](commerce.md)); `VERSION` |
| `@crombolo/crombolo/schema` | a site's definitions (story 496) | what a definition file imports: `pageType`, `blockType`, `composition`, `dataType`, `mediaType`, `memberType` and the types of what they take and give; the data types and content types that ship, by alias (`textstring`, `seoFields`, `Image`); `PropertiesOf` and `PropertiesOfType` ([`schema-as-code.md`](schema-as-code.md), "Definitions in TypeScript") |
| `@crombolo/crombolo/content` | a site's content files (story 504) | what a content file imports: `page`, `element`, `media`, `folder`, `dictionary` and the `html` tag, each typed by the type it is written against ([`bundles.md`](bundles.md), "An item in TypeScript") |
| `@crombolo/crombolo/bundle` | a server bundle's author | `ServerBundle`; its routes (`route`, `BundleRoute`, `RouteHandler`, `RouteContext`, `RouteMethod`, `RouteOptions`); what a handler is given (`BundleRouteContext`, `Principal`, `BundleMember`, `BundleCaller`, `BundleHost` and the capabilities, `BundleMedia` and its types among them); `BundleSection`; `defineBundleTables`, `TablesDatabase` and their types; jobs (`BundleJob`, `OwnerJobs`, `JobInfo`, `JobSchedule`, `JobStatus`) |
| `@crombolo/extension` | an extension's author (story 311) | what `./bundle` offers, as the SDK an extension runs on in its own Deno process: `route`, `defineBundleTables`, `hasSection`, `hasCultureAccess`, the `Result` helpers and the same types. The CMS builds an extension with its own copy, so `./bundle` resolves here too ([`extensions.md`](extensions.md)). Since story 459 it runs no jobs, schedules or event handlers, whose types are the site's own code's, and a back-office caller carries the `workspace` its `api` calls work in |
| `@crombolo/crombolo/navigation` | a site's page code | the functions that end a page early, mirroring `next/navigation`: `redirect`, `permanentRedirect`, `notFound`, `forbidden`, `unauthorized`, the HTTP-named extras (`foundAt`, `movedPermanentlyTo`, `seeOther`, `badRequest`, `gone`, `unprocessableContent`) and `rethrow` (story 206) |
| `@crombolo/crombolo/headers` | a site's page code | `cookies()` and `headers()`, read-only, mirroring `next/headers` |
| `@crombolo/crombolo/server` | a site's page and data code | `site()`, the site's services acting as the visitor; named queries (`NamedQuery`, `QueryCaller`, `QueriesOf`, `SiteQueries`, and `Register` for the config's types); background jobs (`SiteJobs`, `SiteJobStatus`, `JobInfo`, `JobSchedule`, story 187); `Result`, `Ok`, `Outcome`, `ok`, `isOk`, `isOutcome` and their types; `interceptable`, for what happens only on the live site, and the types of its options, its rule (`InterceptRule`, `InterceptRulePlace`) and the visit's `scratch` (`VisitScratch`, `ScratchFile`, `Scratched`), stories 725 to 733, [`actions.md`](actions.md) |
| `@crombolo/crombolo/routes` | a site's route handlers | the route contract bound to crombolo's types (`route`, `RouteHandler`, `RouteContext`, `SiteRoute`, `RouteOptions`, `RouteMethod`, `ROUTE_METHODS`), `Outcome`, `ok`, `FieldError`, `CookieOptions` and `fromRouteModule` (story 211); what a server action is written with, `ActionContext` and `ServerAction` ([`actions.md`](actions.md)) |
| `@crombolo/crombolo/testing` | a site's own tests | `intercept`, which runs a server action as anywhere but the live site would and answers its result, what was intercepted and its scratch store (`InterceptOptions`, `InterceptedRun`, `ScratchStore`; story 728) |
| `@crombolo/crombolo/middleware` | a site's middleware | the middleware contract bound to crombolo's types (`Middleware`, `MiddlewareHandler`, `MiddlewareContext`), `rewrite`, `withCookie`, `NextResponse` and `fromNextMiddleware` (story 210) |
| `@crombolo/crombolo/client` | browser code | `clientAction`, `reviveActions` and `ClientAction`: an island's server actions, revived as functions (story 572) |
| `@crombolo/crombolo/islands-react` | the browser | `mount`, which renders a `'use client'` island with React; Crombolo's island build includes it, and a Vite build lists it as an input (story 209) |
| `@crombolo/crombolo/workspace` | back-office code in the browser | `currentWorkspace`, `chooseWorkspace`, `WORKSPACE_CHOSEN` and `ChosenWorkspace`: the person's workspace, read, chosen and followed; `LIVE_SITE_CHANGED`, the event an extension raises as what its `liveSite` answers changes ([`extensions.md`](extensions.md), "The live site", story 859); imports nothing server-side ([`extensions.md`](extensions.md), "The person's workspace", story 553) |
| `@crombolo/crombolo/publishing` | back-office code in the browser | `saveDraft`, `publish`, `schedule`, `unpublish`, `bringBack` and `publishWorkspace`, with `PublishingAnswer` and the other types: a site's screens publish as the back office's own buttons do, one request each; imports nothing server-side ([`rendering.md`](rendering.md), "Staff screens", story 785). May change in a minor until story 618 |
| `@crombolo/crombolo/transfer` | a tool that writes a site | what a site's files and a content bundle are written with: `siteFiles`, which writes a whole site's definitions in TypeScript (story 508), `validateSchemaSet`, the built-in types, `writeBundle`, `writeBundlePackage`, `newSeal`, `loadBundle`, `openBundle`, `scaffoldFiles` and the bundle's types (story 278); the CMS's own lists a writer translates into, `SECTION_ALIASES`, `RETIRED_SECTIONS`, `KNOWN_PERMISSIONS`, `PRUNED_PERMISSIONS`, `PAGE_LEVELS`, `MEDIA_LEVELS`, `FORM_LEVELS` and `levelVerbs` (story 393) |
| `@crombolo/crombolo/host` | whoever runs sites | `createServer`, `loadConfig`, `cromboloServer` and `ServerHandle`; `createWorker`, `WorkerHandle` and `WorkerHealth`, a node that runs only the jobs (story 223); the media and schema stores; `liveNodes`; the bundle checks (`validateBundlePackage`, `peerRangeProblem`, `checkBundleCode`, `installBundleCode`); the extension roots (`installExtension`, `removeExtension`, `readRecord`, `recordProblems`, `rootOf`, `grantHashOf`, `ROOTS_DIR`, `RECORD_FILE`, `INSTALLED_AS_DEPENDENCY`, with `RecordedExtension` and `ExtensionRecord`, story 332); the handler the Marketplace installs through (`ExtensionHost` and the types of what it is asked and answers, story 824, [`bundles.md`](bundles.md#the-marketplace-through-the-host)); the signature check (`verifyPackage`, `verifyProvenance`, `provenanceProblem`, `describeProvenance`, story 244); and the operations a deploy runs (`upgradePlan`, `upgradeFix`, `contentCheck`, `contentImport`, `siteExport`, `findTemplate`; `importStager` and `ImportStagerOptions`, an import's stager to pass as `contentImport`'s `stage` (story 700), and `contentImport`'s `server`, a server whose database the import uses and leaves open, shared with the stager (story 707); a site's members in a file of their own: `membersExport`, `membersImport`, `membersRuns`, `membersRevert`, story 477, and its users in theirs: `usersExport`, `usersImport`, `usersRuns`, `usersRevert`, story 479; with `TransferInput`, `ContentImportInput` and `Vouch`); and `ownerSetup`, with `OwnerSetup` and `OwnerSetupInput`, the role and schema a custom-table owner needs, for a host that makes them itself (story 321) |

`@crombolo/crombolo/branding` (the marks and the palette) and the JSX runtimes
are supported too. The JSX runtimes' names are the JSX compiler's contract, not
ours.

Every name each entry point exports is listed in [`api/surface.json`](api/surface.json).

## The promise, before 1.0

- **A patch never breaks the supported API.**
- **A minor may remove or change an export, after a deprecation.** The export
  first spends one minor still working, marked `@deprecated` where it is
  exported, and named in the release notes with its replacement. When that is
  impractical, the release notes say why.
- **A name marked `@mayChange` may change in a minor** without a deprecation, said in the
  release notes. `api/surface.json` lists them under `mayChange` (story 785).
- **Everything else is internal and can change in any release.** That covers
  every other `@crombolo/*` package except the ones below, and any deep import
  into a package.

These packages are supported in their own right:

| Package | What is supported |
| --- | --- |
| `@crombolo/cli` | the `crombolo` command and its documented flags (its JavaScript exports are internal: use `./host`) |
| `@crombolo/common` | the contracts outside code is written against: `Result` and `Outcome`, the middleware contract with `rewrite` and `withCookie` (story 210), and the route contract with `route` (story 211); no dependencies |
| `@crombolo/delivery-client` | the typed Delivery API client |
| `@crombolo/next-integration` | the Next.js front end: `createCrombolo`, the caching adapters, route handlers, middleware, components and image loader (story 208) |
| `@crombolo/contracts`, `@crombolo/remote-conformance` | the API documents and the remote protocol's conformance checks (`docs/remote-protocol.md`) |
| `@crombolo/simple-redirects`, `@crombolo/entra` | as bundles: the factory a site wires, and the screens |
| `@crombolo/shopify`, `@crombolo/commerce-sample` | a site's shop: `shopify()` and `sampleCommerce()`, the connectors a site names as `commerce` ([`commerce.md`](commerce.md)) |
| `@crombolo/deepl`, `@crombolo/translation-sample` | a site's translation service: `deepl()` and `sampleTranslation()`, the connectors a site names as `translation` ([`translation.md`](translation.md#through-a-service)) |
| `@crombolo/plausible`, `@crombolo/google-analytics` | a site's analytics tools: `plausible()` and `googleAnalytics()`, which a site names in `analytics.tools` ([`analytics.md`](analytics.md)) |
| `@crombolo/typesense` | site search by a Typesense server: `typesenseSiteSearch()`, which a site names as `search.site` ([`search.md`](search.md), "Typesense") |

The internal packages are still published, because `@crombolo/crombolo` depends
on them. Each one's `package.json` description and README say it is internal.

## How it is held

- **The snapshot.** `tests/api-surface.test.ts` reads each entry point's
  explicit export lists. It fails on any `export *`, on any subpath beyond the
  agreed ones, and on any name added or removed against `docs/api/surface.json`.
  A deliberate change runs `bun run generate`, which lists each name added or
  removed, and commits the new snapshot,
  so the change shows in review. Names are held, not signatures: TypeScript 7's
  native compiler has no stable JavaScript API to read them with.
- **Deprecations.** Every name marked deprecated still resolves where it was,
  and is exported from the entry point it moved to.
- **The import boundary.** The first-party bundles, the sites in `sites/` and
  an outside-consumer fixture (`tests/fixtures/consumers/`) may import
  `@crombolo/*` only through the supported entry points and the bundle packages
  a site wires. The fixture is a site config, a server bundle and a host script.
  The suite type-checks it, boots a site with its bundle wired, and calls the
  bundle's route.

## Not a sandbox

This is a stability boundary, not a confinement. A site's own code, and a
server bundle its config imports, run in the server process with everything that
process can reach: the database, the files and the environment. An installed
extension the CMS starts runs in a Deno process of its own, which can reach only
what its grant gives it ([`extensions.md`](extensions.md), story 311).

What an extension can reach, what stops it, and the stories that confined it (`306`–`313`), are in
[`extension-threat-model.md`](extension-threat-model.md).

## Moving to the entry points (0.34.0)

Names that belong to a bundle's author or a host moved off the root. They still
work at the root through 0.34, marked deprecated:

| Name | Now in |
| --- | --- |
| `ServerBundle`, `ServerBundleRoute`, `BundleRequest`, `BundleHost`, `BundleCapability`, `BundleDocuments`, `BundleLog`, `BundleMethod`, `BundleRedirects`, `BundleRedirectRule`, `BundleRedirectInput`, `BundleSection`, `Principal`, `AppAlias` | `@crombolo/crombolo/bundle` |
| `defineBundleTables`, `assertBundleTables`, `bundleTablesCompatibility`, `BundleTables`, `BundleStep` | `@crombolo/crombolo/bundle` |
| `createServer`, `loadConfig`, `liveNodes`, `LiveNode`, `BundleReload`, `ReloadedBundle` | `@crombolo/crombolo/host` |
| `validateBundlePackage`, `peerRangeProblem`, `BundlePackage`, `CromboloField`, `PackageJson` | `@crombolo/crombolo/host` |
| `checkBundleCode`, `installBundleCode`, `BundleCodeCheck`, `BundleCodeInstall`, `BundleCodeOptions` | `@crombolo/crombolo/host` |

A host that imports `upgradePlan`, `upgradeFix`, `contentImport`, `siteExport`
or `findTemplate` from `@crombolo/cli` takes them from
`@crombolo/crombolo/host` instead. A bundle that imported types from
`@crombolo/server` takes them from `@crombolo/crombolo/bundle`, and drops the
dependency in favour of its peer on `@crombolo/crombolo`.

## `<Form>`'s `components` and `className` (story 096)

Gone in 0.109.0, with the forms they drew (below). A form's markup is its component,
`components/forms/<alias>.tsx`, or `components/forms/default.tsx` for every form without its own
([`forms.md`](forms.md#a-form-as-a-component-story-741)).

## Forms as they were written before (0.109.0)

**An exception to the promise above.** What a `.form.ts` file and its `handlers/` were written with is gone with
them (story 752), as a site that still has either does not start. `crombolo upgrade check --fix` converts a site's
forms, and writes none of these names.

| Gone | From | In its place |
| --- | --- | --- |
| `form` and the types of its definition | `@crombolo/crombolo/schema` | `formType`, and `defineForm` |
| `formHandler`, `formValidator`, `FormEntry`, `FormValues`, `FormHandler…`, `FormValidator…` | `@crombolo/crombolo/server` | `formAction`, whose `entry` is typed by the form's type; `onApproved` |
| `FormLayoutProps`, `FormLayoutComponent`, `FormGroup`, `FormPage`, `FormFieldPart`, `FormGroupPart`, `FormPagePart`, `FormFieldAlias`, `FormFieldComponents`, `FormFieldRenderer`, `FormFieldRenderProps` | `@crombolo/crombolo` | the markup given to `defineForm`, `FormMarkupProps`, `FormStep` |
| `<Form>`'s `submission`, `components`, `className`, `layout`, `layoutProps`, `token` and `action`; `submission` among a page's props | `@crombolo/crombolo` | nothing: a form is told what was sent from it |
| `formAction`, a form's address, from this entry alone | `@crombolo/crombolo` | a form's component, posted for you. `formAction` from `/server` is another, and stays |
| `SchemaForm`, `SchemaFormField`, `SchemaFormGroup`, `SchemaFormPage`, `FormCondition`, `FormFieldType`, `FormSubmissionState`, `SubmittedValues`, `allFormFields`, `formFieldType`, `storingFormFields` | `@crombolo/crombolo` | `EmailForm`, for the `form` an e-mail template is given |
| `element(form, …)` and `LibraryFormWritten` | `@crombolo/crombolo/content` | `element` of a block type of the site's own |

## Media read asynchronously (0.35.0)

**An exception to the promise above.** The accessors that can resolve media
changed in place in 0.35.0, with no minor of deprecation (story 197). Media
left the published snapshot, so a value that names media is looked up as it is
read, and a lookup is asynchronous. Keeping the synchronous accessors working
for one more minor would have meant keeping every media item in every server's
memory for that minor, which is the problem the release fixes.

| Accessor | Was | Now | The change to make |
| --- | --- | --- | --- |
| `model.media(alias)` | `MediaWithCrops[]` | `Promise<MediaWithCrops[]>` | `const [hero] = await model.media('hero')` |
| `model.value(alias)`, a Media Picker | `MediaWithCrops \| MediaWithCrops[] \| null` | a promise of the same | `await model.value('hero')` |
| `model.value(alias)`, a Multinode Treepicker | `PublishedContent[]` | `Promise<Array<PublishedContent \| PublishedMedia>>` | `await model.value('related')` |
| `model.value(alias)`, a Multi URL Picker | `Link[]` | `Promise<Link[]>` | `await model.value('links')` |
| `model.html(alias)` | `RawHtml` | `RawHtml \| Promise<RawHtml>` | none in JSX: `{model.html('body')}` renders either |
| `model.value(alias)`, rich text | `string` | `string \| Promise<string>` | use `html()` |
| `model.text(alias)`, rich text | links to media resolved | links to media are `#` | use `html()` |
| `effectiveMeta(…)` | `EffectiveMeta` | `Promise<EffectiveMeta>` | `await effectiveMeta(…)` |
| `SeoHead` | `RawHtml` | `Promise<RawHtml>` | none in JSX |

The same holds on a block's elements (`content.value()`, `content.html()`, and
the new `content.media()`). A component that awaits one is declared `async`;
JSX renders async components as any other. `crombolo components check` reports
each use that does not wait, and `crombolo generate` types these properties as
promises. `menu()`, `text()` and every other editor's `value()` are unchanged.
`MediaWithCrops` and `PublishedMedia` are now exported as types from
`@crombolo/crombolo`.

## Member and public routes (0.35.0)

Story 186 added names to `./bundle` and `AntiforgeryMeta` to the root, and
changed nothing a bundle already wrote. `ServerBundleRoute` is now a union on
`audience`: a route that names none is a `BackofficeBundleRoute`, whose handler
is given `BundleRequest` as before; a `MemberBundleRoute`'s handler is given
`BundleMemberRequest`, with `member: BundleMember` and no `principal`; a
`PublicBundleRoute`'s is given `BundlePublicRequest`, with neither. Every
request also carries `caller: BundleCaller`. `bundles.md`, Part 3, "Routes for
members and visitors".

## Route handlers replace bundle routes (0.37.0)

**An exception to the promise above.** Story 211 retired 186's bundle routes
with no minor of deprecation, at the maintainer's decision.
`ServerBundleRoute`, `BackofficeBundleRoute`, `MemberBundleRoute`,
`PublicBundleRoute`, `BundleAudience`, `BundleRateLimit`, `BundleRequest`,
`BundleMemberRequest` and `BundlePublicRequest` are gone. A bundle's routes
are `route()` handlers (`BundleRoute`), given `(request, context)` with the
capabilities on `context.bundle`. Site routes no longer answer under
`/crombolo/bundle/<id>/`. A package with a server half declares
`"schemaVersion": 2`, and one that does not is refused. `bundles.md`, Part 3,
"Routes", lists the changes to make.

## Moving a change through the Management API (0.72.0)

Story 394 adds `GET <backoffice>/crombolo/api/changes/{id}/bundle`,
`GET <backoffice>/crombolo/api/workspaces/{key}/change` and
`PUT <backoffice>/crombolo/api/changes`: the remote's export and import of a change,
for a sign-in token in `Authorization`, never a cookie. They need the remote's rights:
*Pull* to export, *Apply changes* to check, stage or apply, and *Install code* for a
change carrying code. A workspace is exported only by an administrator or a member who may
open all it holds (story 902), and a recorded change only by someone who may (story 908). `CROMBOLO_APPLY_CHANGES_BY=exchange` honours *Apply changes*
only for a sign-in exchanged through a provider's `remoteExchange.applyAudience`.
[`changes.md`](changes.md), "Moving a change without the remote", has the details.

## A bundle's tables move into a place of their own (0.38.0)

**An exception to the promise above.** Story 189 moved a bundle's tables out
of crombolo's schema, with no minor of deprecation, at the maintainer's
decision (189, decision 10): nothing outside the repository used them.
The `tables` capability, `BundleTablesCapability`, `TableHandle`, `Where` and
`SiteSql` (`site().sql`) are gone. A bundle that declares tables gets
`context.bundle.database`, a Kysely handle typed from its steps, without asking
for a capability; a backfill is handed the same handle. The site's own tables
are queried through `site().queries`. `bundles.md`, Part 4, "Moving from 062's
prefixed tables", says what happens to tables already made.

## Bundles declare their permissions (0.38.0)

**An exception to the promise above.** Story 222 moved the bundle format to
schema 3 with no minor of deprecation, at the maintainer's decision: a server
half declares `crombolo.permissions`, and one written for schema 2 is refused.
`@crombolo/crombolo/bundle` is unchanged; what changed is the package's
manifest, and that a capability refuses a method its declared permissions do
not cover. `bundles.md`, "Permissions", lists them.

## The provenance check from the host entry (0.46.0)

A host that installs bundles for other people's sites (story 181) checks a
bundle's signature (story 060) the way the CMS does, from
`@crombolo/crombolo/host` (story 244). Nothing is removed, and signing is not
offered here: that is a CI job's, with `crombolo bundle sign`.

| Export | For |
| --- | --- |
| `verifyPackage(path, options?)` | a package directory or `.tgz`: its `ProvenanceResult` |
| `verifyProvenance(dir, options?)` | a package directory |
| `provenanceProblem(result, policy)` | why the site's `ProvenancePolicy` refuses it, or `undefined` |
| `describeProvenance(result)` | the line the back office shows: *Signed: built from …*, *Not signed* |
| `ProvenanceResult`, `ProvenanceState`, `ProvenanceSource`, `ProvenanceLinks`, `ProvenancePolicy`, `SignaturePolicy`, `VerifyProvenanceOptions` | their types |

A result's `state` is `signed`, `unsigned`, `invalid` (the signature does not
check out), `local`, `vouched` (the host applied it, story 319), or **`unchecked`**: Sigstore's public trusted root, fetched
through TUF at most hourly and cached, could not be had and none was cached, or the code that
checks a Sigstore signature, loaded at the first one (story `821`), could not be loaded.
`provenanceProblem` refuses `invalid` and `unchecked` under every policy; an
`unchecked` bundle is worth trying again, an `invalid` one is not. Nothing
throws. `VerifyProvenanceOptions.trustedRoot` takes a trusted root of the
host's own, as JSON, in place of the public one.

## Extensions installed by a host (0.62.0)

A host that installs a site's extensions itself (story 332) installs them the
way the Marketplace does, from `@crombolo/crombolo/host`, rather than copying
the record's format. Nothing is removed.

| Export | For |
| --- | --- |
| `installExtension(siteDir, { name, version?, integrity?, file?, policy?, registry? })` | installs into `extensions/<id>/` and writes the line: `{ ok: true, id, root, line, provenance }` or `{ ok: false, problems }` |
| `removeExtension(siteDir, id)` | deletes the root and the line, and nothing else: `{ removed }` |
| `readRecord(siteDir)`, `recordProblems(siteDir)` | the record, and where it and the roots disagree |
| `rootOf(siteDir, id)`, `ROOTS_DIR`, `RECORD_FILE` | where the roots and the record are |
| `grantHashOf(permissions, origins?)` | the hash a line keeps of what was granted |
| `INSTALLED_AS_DEPENDENCY` | what the boot says of an extension the site lists as a dependency |
| `InstallExtensionOptions`, `InstallExtensionResult`, `RecordedExtension`, `ExtensionRecord`, `BundleCodeRoot` | their types |

`installExtension` takes the newest version the site's CMS can run when none is
given, or the newest of a range; an exact one that needs another CMS is refused
([`bundles.md`](bundles.md#which-version)). It takes a packed
`.tgz` as `file`, which it keeps in the site's `bundles/`. It checks the
signature against the site's `CROMBOLO_BUNDLE_SIGNATURES` and
`CROMBOLO_BUNDLE_SOURCES` unless a `policy` is passed in their place; a
signature that does not check out is refused under any policy. It refuses what
the Marketplace refuses: a package that is not an extension, a site package, a
schema before 6, a manifest with problems, and an `integrity` the registry or the
installed lockfile does not match, and it takes out again whatever landed and
turned out to be one of these. It grants nothing and applies no content: the
site's config (`extensions.<id>.grant`) or an administrator grants it.

```ts
import { installExtension, recordProblems } from '@crombolo/crombolo/host'

for (const { name, version, integrity } of hostList) {
  const result = await installExtension(siteDir, { name, version, integrity })
  if (!result.ok) throw new Error(`${name}: ${result.problems.join('; ')}`)
}
const problems = recordProblems(siteDir)
```

`installBundleCode` now installs each extension root the code carries from its
own lockfile, as `crombolo site apply` does, and its result's `roots` names each
with whether it installed; one that did not is among the problems too.
`checkBundleCode` installs them in its scratch copy and names a root that does
not match its line, and an extension the code's `package.json` lists as a
dependency that the boot would not run.

## The worker from the host entry (0.39.0)

`createWorker`, `WorkerHandle` and `WorkerHealth` (story 223) are exported from
`@crombolo/crombolo/host` as well as `@crombolo/server/worker`, so a host that
boots its own nodes with `createServer` can boot a worker the same way:
`createServer` refuses the role, and a host should not reach into
`@crombolo/server` for it. Nothing is removed.

## A host vouches for the bundles it applies (0.58.0)

**An exception to the promise above.** Story 319 removed `provenance: 'local'`
from `TransferInput`, with no minor of deprecation: it was never documented as a
host's. A host that authenticates the site bundles it applies says so with a
third argument, which no request can carry:

```ts
import { contentCheck, contentImport } from '@crombolo/crombolo/host'

await contentCheck(config, { bundle: dir }, { vouchedBy: 'host' })
await contentImport(config, { bundle: dir, backupTaken: true }, { vouchedBy: 'host' })
```

`content-transfer.md`, "Hosting", says what it skips and what it keeps. A host
that passed `provenance: 'local'` passes `{ vouchedBy: 'host' }` instead.

## Setting member types and languages (0.118.0)

A host sets a site's member types (story 1256) and languages (story 946) while it is in use, from a
process of its own beside the servers. No replace or push brings either. Each call takes
`{ vouchedBy: 'host' }`, is whole or nothing, is in the audit log as "The host", and works on a site
whose content is locked, with `runtimeInstalls` off and with `schemaWritable` false.

```ts
import { contentCheck, removeLanguage, setDefinitions, setLanguage } from '@crombolo/crombolo/host'

const host = { vouchedBy: 'host' } as const
const files = { 'schema/member-types/customer.type.ts': text } // null removes the type

const { missingLanguages = [] } = await contentCheck(config, { bundle }, host)
await setLanguage(config, { isoCode: 'fr-FR', name: 'French', fallback: 'en-US' }, host)

const shown = await setDefinitions(config, { files, check: true }, host)
// Ask about shown.lost, minutes later if need be.
await setDefinitions(config, { files, accept: shown.lost.map(({ id }) => id) }, host)

const { accept } = await removeLanguage(config, { isoCode: 'fr-FR', check: true }, host)
await removeLanguage(config, { isoCode: 'fr-FR', ...(accept ? { accept } : {}) }, host)
```

- **`setDefinitions`** takes member types only. A workflow's file, or any other, is refused by name;
  an administrator changes a workflow (`crombolo workflows … --profile`).
- **`lost`** names each member type or field that goes with answers in it: `type`, `field` (null for the
  type itself), `fieldType`, and how many `members`. Each `id` holds that count. The call is refused where
  more would go by then, and answers `lost` again as it now is. Accepting a type accepts its fields.
- **A call that only adds** has nothing in `lost` and needs no `check` or `accept`.
- **`setLanguage`** adds a language or changes the one there is. What is left out stays as it is. One that
  is there as given is left, with `changed: false`.
- **`removeLanguage`** answers what is in the language, by kind with counts, as `language.use`. `accept`
  stands for exactly that, so any change of it since is refused, with the new one answered. It is null
  where nothing is in it. The default language, one another falls back to, and one an approved or scheduled workspace
  holds are refused. `inFiles` says that the site's files still have it, where the call may not write them: take it
  out of them, or the next start in which they are read adds it back, empty.
- **A refusal is an answer,** not an error: `changed: false` with `problems`.
- **Servers already running** take each up by themselves within 5 seconds, sooner on Postgres.
- **The files** are changed in the folder of whoever calls. Servers with a folder of their own go on with
  what the database has, but a deploy of newer files without the change puts it back, so make it in the
  files you build from too.
- **Order:** languages, added types and added fields before a replace, removals after it.
- **Whether a site has them:** the exports themselves, and `host-definitions` among the remote protocol's
  capabilities.

`contentCheck` answers `missingLanguages`: each language the file has and the site lacks, with its name,
fallback, `mandatory`, `default`, and whether the file's content is in it (`used`). `contentImport` takes
no list of languages to bring yet: that comes with `--languages` (story 946).

## A site is written in TypeScript (0.93.0)

`siteFiles(set, options)` from `@crombolo/crombolo/transfer` answers every file of a
schema set, `{ path, text }` from the site's folder (story 508): page types, block types
and compositions under `components/`, each page and block type with a template typed from
it unless `options.templates` gives one; data, media and member types, `schema.ts`,
`languages.ts`, user groups, webhooks, forms and workflows under `schema/`; `domains.ts`
beside it. A definition names another by importing its file, so the whole site is written
at once. A set `validateSchemaSet` refuses throws `SiteFilesError`, with its problems.
`scaffoldFiles` writes a new site in the same form.

**An exception to the promise above.** `writeContentType`, `writeDataType`,
`writeMediaType`, `writeMemberType`, `writeLanguages`, `writeSchemaVersion`, `fileNameFor`
and `writeDomainsFile` were deprecated in story 508 and removed in 0.93.0 (story 509),
after one release rather than the usual two minors: 0.93.0 reads only the files
`siteFiles` writes, so what they wrote was a site that does not start.

| Was | Now |
| --- | --- |
| `writeContentType(type)` to `schema/content-types/<file>` | `siteFiles(set)`: `components/content-types/<alias>.type.ts` |
| `writeDataType`, `writeMediaType`, `writeMemberType` | `siteFiles(set)`: `schema/<kind>-types/<alias>.type.ts` |
| `writeLanguages`, `writeSchemaVersion` | `siteFiles(set)`: `schema/languages.ts`, `schema/schema.ts` |
| `writeDomainsFile(domains)` | `siteFiles(set, { domains })`: `domains.ts` |
| A template written by the tool, untyped | `options.templates`, or the scaffold, typed from its type |
