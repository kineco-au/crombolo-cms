# Backoffice hosting

How the real Umbraco 19 backoffice SPA is served from Bun. The facts here were
verified against Umbraco-CMS at `release-18.2.0` and its published npm tarball, and
moved to `release-19.0.0` by story `277`.

## Where the client comes from

The backoffice is consumed from npm, pinned to `@umbraco-cms/backoffice@19.0.0`,
and completed into a browser-runnable tree by a Bun script. **No Node, no npm
scripts, no .NET/NuGet anywhere in this project.**

### Why npm alone is not enough

The npm package is the `build:for:npm` output — `tsc --declaration` only. The CMS
ships `build:for:cms`, which additionally runs 42 per-package Vite builds,
`generate:manifest`, and `copy-to-cms.js`. Inspecting the tarball
(23 MB unpacked, 15,396 files) against what the HTML shell references:

| Needed | In the npm tarball? |
| --- | --- |
| `apps/app/app.element.js`, `packages/**`, `libs/**` | yes |
| `assets/lang/*.js` (28 locales) | yes |
| `external/*` | present, **but only as re-export stubs** |
| `css/umb-css.css`, `light.css`, `dark.css` | **no** |
| `umbraco-package.json` (the importmap manifest) | **no** |
| `assets/favicon.svg`, logos | **no** |

The `external/*` problem, concretely — npm's `dist-cms/external/lit/index.js` is:

```js
export * from 'lit';
export * from 'lit/decorators.js';
…
```

Bare specifiers nothing resolves: `lit` is a `peerDependency` supplied "for types
only", and Umbraco resolves it at runtime from the *Vite-bundled* external.

Helpfully, `apps/app/app.element.js` imports **relatively**
(`../../external/lit/index.js`, `../../packages/core/auth/index.js`), so the
import map is needed only for bare `@umbraco-cms/backoffice/*` specifiers used by
dynamic imports and plugins — not for the app's own module graph.

### The fork of Umbraco's client

The client is built from Crombolo's fork of Umbraco's back-office client (story
`235`), not taken from npm. The fork lives in this repository as two branches:

- **`umbraco/upstream`:** Umbraco's `src/Umbraco.Web.UI.Client`, one snapshot
  commit per Umbraco release (`release-19.0.0` now), with its MIT license.
- **`umbraco/crombolo`:** Crombolo's changes as ordinary commits on top.

`main` builds the commit named in `packages/backoffice-dist/UMBRACO_CLIENT`.

```bash
bun run fork:checkout   # umbraco/crombolo at vendor/umbraco-client/, which main ignores
# edit and commit there, as on any branch
bun run fork:pin        # the worktree's HEAD becomes the commit main builds
bun run vendor:backoffice
git push origin umbraco/crombolo   # before main: CI builds the pinned commit from the remote
```

- **The build:** `scripts/fork.ts` exports the pinned commit into
  `output/umbraco-client/<commit>/`, runs Umbraco's own `npm ci`, `build:for:npm`
  and `npm pack` there, and unpacks the package. That package is byte for byte
  what Umbraco publishes to npm, and it is what `vendor:backoffice` works from.
  Each commit is built once. The build needs Node 24 and npm 11, the client's
  `engines`, as build tools only. Nothing .NET, and nothing a site installs.
- **What the fork changes:** each change is a commit, `Crombolo: …`, so
  `git log umbraco/upstream..umbraco/crombolo` lists them all.
  - **Umbraco's bugs:** the sign-in modal closing twice, deprecations logged in
    production, a document editor torn down while its tab's route was still loading
    (`provideAt is not a function`, met when a workspace switch reopens the section), a
    list left within the 100ms its load waits (`Missing repository`, met leaving Media at once;
    story 652).
  - **Its text:** Settings out of the section tabs, the redirect setting's
    name, the logo's link, the log viewer's searches, the client credential
    prefix, the page title.
  - **What is deleted:** telemetry, profiling, the news feed and the Settings
    welcome.
  - **A column for side panels:** beside main, in the shell.
  - **The code editors fill their screen:** shared components, stylesheets and scripts, with Insert and
    Query builder in a bar below the file's name.
  - **Sections open once the entry points have started:** the shell shows its
    main area, where sections and editors live, only once every
    `backofficeEntryPoint` has finished its `onInit`. So on a slow fresh load an
    editor's first read already goes in the tab's workspace and is taken as its
    own load (`workspaces.js`, `edit-conflicts.js`).
  - **Users are in Settings** (story 429): the section's address is `settings/users`, it has no
    tab, and `section/user-management/...` forwards (`moved-sections.ts`). It needs Settings.
  - **Live Media has no tab** (story 546): on the live side it is reached under Live Content,
    as Media is under Content on this side.
  - **A section may come with another's grant:** `meta.allowedWith` names it, as Workspaces
    names Content, so it is a section with no grant of its own.
  - **A save that fails always says so, once:** the content editors' base notifies of a
    missing name, of fields that stop a save, and of what a request leaves unsaid (401, 403,
    404, anything thrown); what the request told of already is not told again.
  - **Every tree's rows carry the workspace's marks:** the shared tree row puts
    `crombolo-item-marks` after an item's name, given the item's `unique`. The plugin
    defines it (`item-marks.js`, `docs/workspaces.md`); where it defines none, nothing shows.
  - **An item's screen has a place at its top** (story 679): the workspace editor puts
    `crombolo-screen-banner` above the screen's views, given the item's `entityType` and `unique`
    from its entity context. The plugin defines it (`screen-banner.js`), for the "Changed in Main"
    line now and story 668's read-only banner next; where it defines none, nothing shows. While it
    has the `fills` attribute, the rest of the screen is hidden, so what it asks takes the
    screen's place.
  - **And one at its foot** (story 1154): `crombolo-screen-foot`, below what the screen shows, given the
    same. While it has the `shows` attribute, the content ends above it and doesn't fill the screen. The
    plugin defines it (`recycle-bin-item.js`), for what was deleted with an item in the recycle bin.
  - **The preview's bar is the plugin's to fill** (story 582): it puts `crombolo-preview-apps` where the
    `previewApp` extensions were, and hides *Preview Mode* while that has `folded`. The plugin defines
    it (`preview-bar.js`): the apps side by side, and where they do not fit, those whose manifest has
    `meta.staysInBar`, which is *Page tools*, and a "…" button that opens the others. The window's own width
    is the page's too: the plugin lifts Umbraco's 920 pixels in a preview. Where it defines none, no app shows.
  - **The preview's frame says when the site's app draws the page** (story 827): the window's own `in=app` goes on to the frame's
    address, which the server sends on to the app.
  - **The schedule dialog has a place below its times** (story 778), `crombolo-schedule-question`.
    Nothing defines it since story 786, so nothing shows.
  - **A tree root may say how many it holds** (story 532): a root model's `count` is drawn
    beside its name, and Document Blueprints' root takes its own icon and the `count` the
    server's root answer carries.
  - **Blueprints' addresses in Settings** forward to the Library (`moved-sections.ts`), where
    Umbraco 19 moved them.
  - **Signing in here** goes to `login` below the back office's own path, wherever that is.
  - **A block editor's minimum counts once something is added** (story 630), as in Umbraco 19 and on
    the server. A grid area's counts always.
  - **A grid block keeps what is in an area its grid no longer has** (story 973), and says how many blocks are there.
    Umbraco empties the area.
  - **A section's layout from a manifest:** `sectionLayout`, which Settings'
    landing page uses (see "Settings" below).
  - **What the theme reaches** (story 237): the header's hairline, its
    current tab's text, and the sidebar's ground read `--crombolo-*` tokens.
    Buttons in the header draw in the header's ink. The header's logo has cream lettering where the header is
    dark: the Dark theme, the live side and High contrast (story 847).
  - **Accessibility** (story 275), each to offer upstream:
    - an unpublished page's name takes `--umb-document-tree-item-draft-color` in place of 60%
      opacity, which the themes set;
    - a property's editor settings link is named with the editor it shows;
    - the member type filter is named with the type it shows;
    - the image cropper's focal point is a slider, with its place as its value;
    - an entity's actions sit above a card's own open button, where checkers took them for covered.
  - **Languages can be read** (story 844), each to offer upstream but the words:
    - the list beside an item's name takes the text colour, in every theme, and shows *Open in split
      view* after each language's name, where it covered it on hover;
    - its button says *Languages*, and side by side each names its language, cut short where the side is
      narrow; the button's name to a screen reader starts with what it shows, *Read-only*
      included (story 1119), and the one that closes a side has a name;
    - the name field gives way to the tabs on a narrow side, which it ran under;
    - a shared field's tag always shows, not only on hover or focus;
    - a type's design tags each property that varies *Varies by language*, and the editor link's name has its tags;
    - an open item's breadcrumb ends with its default language's name in brackets where it has none in the
      language, as its row in the tree does; it ended with nothing.

    The tags' colours are `--crombolo-tag-shared`, `--crombolo-tag-varies`, their `-text` and `--crombolo-tag-line`,
    set in `theme.css` and `theme-dark.css`.
  - **Umbraco's own deprecations stay silent** in production wherever the
    client is served. Umbraco recognised its own code only under
    `/umbraco/backoffice/`, so under `/crombolo/backoffice/` each of its internal
    deprecations printed, rebranded into nonsense ("removed in Crombolo 20").
    Our plugin's are still reported.
  - **Extension Insights lists extensions only:** Umbraco's own `bundle`
    manifests, about 38 loaders that each register an area's extensions, are
    left out of the list and its type picker. They shared the word with
    Crombolo's bundles, and the extensions they load are listed anyway.
  - **No Packages section** (story 238): Bundles is a Settings tool from the
    plugin. A `section/packages/...` address forwards to it, keeping the rest
    of the path and the query (`moved-sections.ts`, with a test).
  - **Redirects are a Settings tool:** Umbraco's Redirect URL Management
    dashboard moved from Content to Settings, where it is the Redirects card.
  - **The copy dialog does not offer "Relate to original"** (story 271).
    Relations are derived from the values rather than stored, and a copy
    records no origin, so the toggle had no effect; the copy is sent with
    `relateToOriginal: false`.
  - **A type can open read-only** (story 501): the type workspaces have a
    `readOnlyGuard`, as content workspaces do. While a rule permits it the header,
    the design editor and Settings take no change and offer none. The
    plugin sets the rule from the server's answer (`type-read-only.js`) and hides
    Save with it.
  - **Two sides** (story 545): a section's `meta.cromboloSide` is `here` (the default), `live`
    or `both`, or `none` for a page with an address on this side and no tab on either. Where the plugin sets `umbCromboloHooks.sides`, a live-side section's route is
    `live/section/<pathname>` beside `section/<pathname>`, a `both` section has each, the
    header lists the current side's sections and builds each tab's address for it, the empty
    address opens on this side, an address of a section now on the live side alone forwards
    there (`UmbCromboloSideForwardElement`), `<html>` carries `data-crombolo-side="live"`
    there, and the logo has cream lettering on that side's dark header. A
    `crombolo:reopen-section` event rebuilds the routes, so a section the plugin's page stood
    in for opens, and a section opens again in a workspace just switched to (story 553). Unset,
    every section is this side's, as Umbraco has it.
  - **A place after the logo:** `<crombolo-side-switcher>`, which the plugin defines only where
    the site names its live site.
  - **`umbCromboloHooks`:** the seams Crombolo's plugin plugs into, exported
    with `@umbraco-cms/backoffice/extension-registry`.
- **`umbCromboloHooks`:** Crombolo's own behaviour stays in the plugin, with
  its tests; the fork only asks for it where Umbraco would act. Each seam is
  optional, and unset leaves Umbraco's behaviour.
  - **The views' dialect:** the code editor, the scaffolds, the template's
    layout, translated snippets, hidden Razor inserts (`tsx-editors.js`).
  - **The code editor's colours** (story 455): `codeEditorThemes` adds rules to
    `umb-light` and `umb-dark` as the code editor defines them (`code-editor-themes.js`).
  - **The Insert menu's own entries** (story 264): `showPartialViewInsert`
    brings back the partial view insert, whose tag and import the plugin
    writes, and `extraInserts` adds "A personalised part" (`view-parts.js`).
  - **An editor's own read of its entity:** `edit-conflicts.js`.
  - **Notifications:** whether they can be chosen (`notifications-dialog.js`).
  - **A type's Settings** (story 526): `typeKind` says whether a document type is a
    page type, a block type or a composition (`type-tabs.js`), and Settings shows only
    the boxes that kind can hold.
  - **The two sides** (story 545): `sides` says which side an address is on, the sides a
    section opens on, its address on each, where an old address forwards, and the page shown
    in place of a live-side section while the live site does not answer (`live-site.js`).
- **Publishing from a site's code** (story 785): `@crombolo/crombolo/publishing` is
  `publishing-contract.js`, which a site's code bundles as a copy, so what it sends and hears
  is a contract between releases. Each call is one `POST <backoffice>/crombolo/api/publishing/
  {action}` with the tab's `Crombolo-Workspace`. Before it, the call asks for what is typed in
  the page with `crombolo:editor-values`, cancelable, `{ page, resolve }`; after it,
  `crombolo:published`, `{ action, page, answer }`. The plugin's half, `publishing.js` (its
  own entry point), keeps each document editor open in the tab through a workspace context
  (`publishing-editor-context.js`), answers the first with the editor's data in the
  Management API's model (`publishing-editor-model.js`) where it holds anything unsaved, and
  on the second reloads that editor, or opens a page it made at its own address. A refusal
  whose work a workspace keeps (`keptIn`) raises the second too, and leaves the editor as typed.
  The fork is unchanged.
- **"Saved to <workspace>"** (stories 792 and 1115): where a change goes into a workspace, one toast
  says which, in place of the save's own. `saved-in.js` shows it, `saved-in-model.js` decides it.
  - **A save made in a workspace** is known by its request (`savesAnItem`), through the Management
    API's client or `coveredFetch`. `savesSaid` says it once everything sent with it is answered,
    with *Publish…*, and says nothing where any of it failed. `saves.together` makes one save of
    what a screen saves in several requests, as a type and its files are.
  - **A change made in Main:** `moveToSaved` switches the tab, then says it; and the plugin's half
    of a site's button says it from `crombolo:published`, with *Open*, the page in that workspace in
    a tab of its own. What is to be said is kept in the tab over the switch, for a page that reloads
    on the way.
  - `quietly` closes each success toast shown while the save runs, through the notification
    context's own list. Warnings and refusals stay.
- **Switching in place** (story 553): choosing a workspace, in the switch, on the Workspaces
  page or by back-office code's `chooseWorkspace` (`@crombolo/crombolo/workspace`,
  [`extensions.md`](extensions.md), "The person's workspace"), reloads nothing. One place
  switches, `workspace-choosing.js`, made by `workspaces.js`: it checks the choice as the
  switch offers it, asks an editor with unsaved changes, keeps the choice in the tab, tells
  `crombolo:workspaces-changed` (the strip, the switch and the trees' marks read again) and
  `crombolo:workspace-chosen` with `{ key, name }`, and raises `crombolo:reopen-section`, so the
  open section is built again at the same address and every later request carries the new
  `Crombolo-Workspace`. A section whose manifest has `meta.cromboloFollowsWorkspace: true` is
  left open and follows the event itself. The fork is unchanged.
  - **Unsaved changes** are asked with Umbraco's own route-leave guard: the plugin dispatches the
    router's `willchangestate`, as a navigation away would. An editor with unsaved changes
    cancels it and opens its leave-without-saving prompt (`Umb.Modal.DiscardChanges`), which
    the plugin watches through the modal manager context. Stay cancels the switch: nothing
    kept, no event, and `chooseWorkspace` rejects. Discard switches; the guard's own
    navigation after it, to the address the plugin named, is cancelled the same way, so the
    address stays. A cancel with no prompt within three seconds counts as Stay.
- **The plugin patches nothing at runtime.** `tests/plugin-boundary.test.ts`
  fails on a prototype rewritten, a property redefined, another element's
  shadow DOM touched, or a module Umbraco does not export imported. The plugin
  uses the extension registry, contexts, exported modules and the seams.

**Upgrading Umbraco.**
1. Commit the new release's `src/Umbraco.Web.UI.Client` (and its license) onto
   `umbraco/upstream`.
2. Rebase `umbraco/crombolo` onto it. A conflict is one of Crombolo's changes
   meeting one of Umbraco's, in the file where they meet.
3. Run `bun run fork:pin` and `bun run vendor:backoffice`, then the full browser
   suite.
4. Bump the `@umbraco-cms/backoffice` version in the root `package.json`. It still
   installs the dependencies the client bundles (lit, tiptap, monaco…), which
   have to match the release.
5. Push both branches with the release that pins them.

### `bun run vendor:backoffice`

Closes every gap with Bun, writing `packages/backoffice-dist/dist/` (committed, with a
`VERSION` file recording the upstream version):

| Step | Produces |
| --- | --- |
| 1. copy the fork's package's `dist-cms/{apps,packages,libs,assets}` | the app itself |
| 2. `bun build dist-cms/external/<m>/index.js --target=browser --format=esm` for each of the 10 externals | self-contained `external/*` bundles |
| 3. copy `node_modules/@umbraco-ui/uui/dist/themes/{light,dark,high-contrast}.css` | 3 of the 4 stylesheets |
| 4. copy 3 files from `packages/backoffice-dist/upstream-static/` — `css/{umb-css,rte-content,umbraco-blockgridlayout}.css`. Umbraco's three SVG marks are deliberately not seeded; `BRANDED_ASSETS` serves crombolo's at those paths | the rest |
| 5. bundle every remaining bare specifier the tree imports (27 of them: all `@tiptap/*`, `diff`, `uuid`) into `deps/<specifier>/`, each from a generated shim entry | third-party code the client imports directly rather than through `external/*` |
| 6. generate `umbraco-package.json` from the package's `exports`, extended with the `deps/` entries | the import map |
| 7. `bun build` the client's own modules — every import-map target under `apps/`, `packages/`, `libs/`, plus the shell's `app.element.js` — with `splitting` on | 132 entry points and ~1,870 shared chunks, in place of one file per source module |

`packages/backoffice-dist/dist/` is **not** committed — it is 69 MB and reproducible in under
a second. What *is* committed is `packages/backoffice-dist/upstream-static/`: the 6 files (60 KB)
that exist only in the Umbraco source tree, so a fresh clone needs nothing but
`bun install`. `bun run vendor:refresh-static` re-seeds them from the fork's
worktree, or from `$UMBRACO_SRC` when set, and is only needed when the pinned
Umbraco release changes.

The generated import map is **self-verifying**: an entry is emitted only if its
target file was actually produced, and anything dropped is reported. An import map
that advertises a module the server does not serve fails at runtime with an opaque
module-resolution error, which is much harder to diagnose than a missing feature.

Step 2 is verified: `bun build` inlines the real dependency and leaves no bare
imports (lit → 91 KB, rxjs → 79 KB, uui → 680 KB).

Step 5 reimplements `devops/importmap/index.js` exactly — for each `exports`
entry ending in `.js`, map `@umbraco-cms/backoffice/<key>` to the path with
`./dist-cms` replaced by `/umbraco/backoffice`. Upstream's generated manifest is
just `{ name, version, extensions: [], importmap }`, so there is nothing else to
reproduce.

### Step 7, and why the client is bundled

npm ships `tsc` output: one file per source module, 7,557 of them. Served verbatim,
a single sign-in fetched **4,583 distinct modules**, and because the login flow is
three full-page navigations — `/crombolo` links the whole graph to discover there
is no session, then `/authorize`, then `/oauth_complete` — each one re-linked the
graph, for **12,964 requests**. Only the first pass touches the network; the rest
are browser cache hits, but every one still costs a request through Chrome's
network stack and a V8 compile. That is the dominant cost of a sign-in, in the
browser suite and for a real editor alike. Bundling takes it to **813 requests**.

Two things constrain the bundle's shape:

- **The import map is a public surface.** An extension imports
  `@umbraco-cms/backoffice/<x>`, so there must still be a file at each mapped
  path. Every mapped target is therefore an entry point, and `splitting` puts
  their shared code in common chunks — which is also what makes a specifier
  resolve to the *same instance* the rest of the client uses.
- **`external/*` and `deps/*` must stay out of it.** Per the note above, the
  client reaches lit **relatively** (`../../external/lit/index.js`) 814 times, so
  a bundler follows those happily and inlines a copy — while the import map goes
  on advertising the standalone bundle. An extension importing
  `@umbraco-cms/backoffice/external/lit` would then get a second
  `ReactiveElement` with its own element registry, which shows up as components
  that quietly fail to render. The build therefore resolves any relative path that
  lands in `external/` or `deps/` back to the bare specifier and marks it
  external; 909 imports are rewritten that way, and `tests/vendor.test.ts` asserts
  no new copy of lit appears.

The unbundled tree still links, so a failed bundle is reported and exits non-zero
rather than silently shipping one file per module. The raw modules stay on disk
but are unreachable from any entry point, which is why `check:modules` walks 1,914
modules rather than the 6,560 it crawled before.

Two further passes were needed once the module graph was actually crawled:

- **Non-runtime pruning.** npm ships `vite.config.js`, `openapi-ts.config.js`,
  `*.test.js` and friends. They are never loaded by a browser, and their
  build-tool imports (`vite`, `@open-wc/testing`) look exactly like missing
  runtime dependencies. 103 files are pruned from the served tree.
- **`package.json`.** `packages/sysinfo/repository/sysinfo.repository.js` imports
  `../../../../package.json` for the version it reports, so it is copied in.

**Bundle each dependency from a shim entry, not its resolved file.** The shim is
one line — `export * from '<specifier>'`, plus `export { default } from …` when the
target has one — and it matters for two reasons:

- Bun **tree-shakes a pure re-export barrel** used as an entry point down to
  nothing, emitting an export clause whose bindings do not exist:

  ```js
  // the whole of deps/uuid/index.js, 152 bytes, before the fix
  export{h as version,b as validate,N as v7,A as v6,T as v4,…};
  ```

  A browser refuses to link that — `Uncaught SyntaxError: Export 'A' is not
  defined in module` — and it takes the whole backoffice down, because the failure
  is at link time, not on first use. Bundling the shim instead yields the real
  10 KB module. Minification is not the cause; the barrel shrinks to nothing with
  `minify: false` too.
- Resolving the path ourselves **pins the Node build** of a package that ships
  separate browser and node entries (`uuid` resolves to `dist-node/index.js`).
  Handing Bun the bare specifier applies browser export conditions instead.

**JSON imports are inlined.** `packages/sysinfo` does
`import packageJson from '../../../../package.json'` for the version it reports.
A browser rejects a JSON module without an import attribute, and the relative path
is written for npm's layout, which has a `dist-cms` level we flatten away — so it
escapes the served root too. Umbraco never hits either problem because its Vite
build inlines the value; vendoring does the same, and `package.json` is then not
served at all.

**Vite import suffixes.** `external/monaco-editor` uses two Vite-only forms —
`monaco-editor/…/x.worker?worker` and `editor.main.css?inline`. A Bun bundler
plugin translates both: each worker is built separately into
`deps/monaco-workers/`, and `?worker` becomes a `Worker` subclass pointing at it;
`?inline` becomes the file's contents as a default-exported string. monaco's
`exports` map in 0.57 rewrites the deep worker paths, so they are resolved from
the package directory instead.

**Dependency patches.** `DEPENDENCY_PATCHES` in `scripts/vendor-backoffice.ts`
fixes a dependency the client bundles, which the fork of Umbraco's own client
cannot carry. Each is a find-and-replace on the pinned package's code, and
vendoring fails if the code it targets has moved.

- A tab's keyboard focus outline is drawn inside the tab, in the theme's focus
  colour, as UUI's other controls draw theirs. Left to the browser, it was blue
  and drawn outside the tab, across the header above it.
- A box's header takes `--uui-box-header-background` and `--uui-box-header-color`,
  unset by default, so the theme bands every box's headline as the Settings
  cards are.

**Measured result:** 168 import-map entries, 10 of 10 externals bundled, 27 bare
dependencies bundled, 103 non-runtime files pruned, 90 MB output.

### Nothing sent out

The back office sends nothing anywhere on its own. Every request it makes goes
to this site's server, and no screen asks to share usage data.

- **Telemetry consent, profiling and the umbraco.com news feed are not
  shipped.** Umbraco's Settings section has a "Telemetry data" dashboard asking
  for consent to send usage data to Umbraco and a Profiling dashboard for .NET's
  MiniProfiler, and its Content section a dashboard relaying umbraco.com's news.
  The fork deletes `packages/telemetry`, `packages/performance-profiling` and
  `packages/umbraco-news` from its source, and their lines from the client's
  package list, so the code is not served at all. `EXCLUDED_PACKAGES` in
  `scripts/vendor-backoffice.ts` names them for the tests that check they are
  gone.
- **Umbraco's client never phoned home anyway.** Its telemetry, news feed,
  version check and help feed are all sent by Umbraco's .NET server. Crombolo's
  server sends none of them. The telemetry, profiling and news endpoints
  answer 410 Gone to any Management API client that asks (see
  [diagnostics](diagnostics.md#telemetry-and-profiling)); the help endpoint
  answers an empty list. The marketplace iframe of marketplace.umbraco.com is
  replaced by crombolo's own view.
- **The installer is unreachable.** Its consent step only posts to the install
  endpoint, which answers 501 on purpose, and the server always reports the
  `Run` level, so the client never routes to it. It is left vendored.
- **Links are not calls.** Help links, the log viewer's "search the web" links
  and links to documentation open only when someone clicks them.
- **Dormant strings.** A few dictionaries carry Umbraco's invitation e-mail
  template, which names an image on umbraco.com. The client never renders it.
  The code editor's TypeScript worker carries the DOM type declarations,
  `sendBeacon` among them, for completions. monaco's own telemetry service is the
  standalone editor's no-op.

`tests/vendor-outbound.test.ts` fails if a re-vendor brings any of this back: the
telemetry package or its dashboard, `sendBeacon`, a fetch, request, socket,
script, image or iframe aimed at an absolute address, or the name of an
analytics collector, in the vendored tree or in crombolo's own plugin.

## Verifying the result

Two checks, because they catch different things.

**Resolution** — `tests/boot.test.ts` crawls every module reachable from
`apps/app/app.element.js` through the served import map and asserts nothing 404s
and nothing is left unresolvable: **6,556 modules, 0 broken**.

**Linking** — `bun run check:modules` (also a test) does what resolution cannot.
A browser additionally checks that every named import is really exported and that
each module is valid ESM, and reports failure as *"Export 'X' is not defined in
module"*. The check walks the same graph, follows `export * from` chains, and
verifies every binding: **6,555 modules, 0 missing exports, 0 that will not link**.

Both bugs above got past the resolution crawl and were caught only by the link
check — `deps/uuid/index.js` resolved and served a 200 with the wrong contents.
Sources go through Bun's transpiler before analysis, because the npm package's
JSDoc contains example `import` statements that a regex would otherwise believe.

Neither is a substitute for opening a browser: together they prove every module
resolves, is served correctly and will link, not that the app throws no runtime
errors.

### The login SPA

`src/Umbraco.Web.UI.Login` is a private package, never published to npm, and its
`tsc` step reaches into `Umbraco.Web.UI.Client/src` via path aliases. Since we are
avoiding the Node toolchain, we ship **our own login page**
(`backoffice-host/assets/login.js`, built from the published UI library) against
the same endpoints. Besides signing in it serves the two links a user may be
sent, as Umbraco's does: `…/login?flow=invite-user&userId=…&inviteCode=…`
verifies the invitation and sets the first password
(`user/invite/verify`, `user/invite/create-password`), and
`?flow=reset-password&userId=…&resetCode=…` sets a new one
(`security/forgot-password/verify`, `…/reset`); with `allowPasswordReset` on,
"Forgotten password?" asks for a link (`security/forgot-password`).

## Static serving

| Route | Serves |
| --- | --- |
| `/umbraco/backoffice/<hash>/*` | `packages/backoffice-dist/dist/*` — the `<hash>` segment is stripped |
| `/umbraco/backoffice/*` | `packages/backoffice-dist/dist/*` |
| `/umbraco/login/*` | `vendor/login/*` |
| `/packages/<name>/*` | the installed npm extension's own directory, resolved from the site's `node_modules` ([`bundles.md`](bundles.md)) |

`<hash>` is a cache-buster Umbraco derives from the version
(`UmbracoBackOfficePathGenerator.BackOfficeCacheBustHash`, SHA1 of version +
minifier config) and rewrites away in middleware. We do the same: compute it from
the vendored `VERSION` file, serve the hashed prefix with
`Cache-Control: public, max-age=31536000, immutable`, and serve the unhashed
prefix with `no-cache`. ETag/304 on all of it.

## The HTML shell

`GET /umbraco` — and **every** sub-path (`/umbraco/section/...`, `/install`,
`/upgrade`, `/logout`, `/preview`, `/error`) — returns:

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <base href="/umbraco/" />
  <link rel="icon" type="image/svg+xml" href="/umbraco/backoffice/<hash>/assets/favicon.svg" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, nofollow" />
  <title>Crombolo</title>
  <link rel="stylesheet" href="/umbraco/backoffice/<hash>/css/umb-css.css" />
  <link rel="stylesheet" href="/umbraco/backoffice/<hash>/css/light.css" />
  <script type="importmap">{ "imports": { … } }</script>
  <script type="module" src="/umbraco/backoffice/<hash>/apps/app/app.element.js"></script>
</head>
<body class="uui-font uui-text" style="margin:0;padding:0;overflow:hidden">
  <umb-app lang="en-US" keep-user-logged-in></umb-app>
</body>
</html>
```

`<base href>` with a trailing slash is mandatory — the client router derives its
base path from it (`packages/core/router/router-slot/util/url.ts`).
`<umb-app>` also accepts `server-url`, `backoffice-path` and `bypass-auth`.

The login shell at `/umbraco/login` is the same minus `umb-css.css`, loading
`/umbraco/login/login.js` and rendering:

```html
<umb-auth lang return-url logo-image logo-image-alternative background-image
          username-is-email allow-user-invite allow-password-reset
          disable-local-login></umb-auth>
```

## Import map

Published from every discovered `umbraco-package.json`:

1. `packages/backoffice-dist/dist/umbraco-package.json` — the core manifest, ~143 entries
   generated from the client's `package.json` `exports`
   (`@umbraco-cms/backoffice/auth` → `/umbraco/backoffice/packages/core/auth/index.js`)
2. each installed npm extension's `crombolo` field, from the site's own
   dependencies ([`bundles.md`](bundles.md)); asset paths are rewritten
   to `/packages/<name>/…`

Then `/umbraco/backoffice` is textually replaced with
`/umbraco/backoffice/<hash>`, mirroring `HtmlHelperBackOfficeExtensions`.

A package manifest is `{ name, id?, version?, allowPublicAccess?, allowTelemetry?,
allowCacheBusting?, extensions: unknown[], importmap?: { imports, scopes? } }`.

### What moves with `backOfficePath`, and what does not

The editor is mounted at `/crombolo` (`CROMBOLO_BACKOFFICE_PATH`, defaulting to
`DEFAULT_BACKOFFICE_PATH` in `@crombolo/core`, the single place the default is
written). Unlike Umbraco, where `UmbracoPath` does not move the API, the
Management API and the live-update hubs move with it, so the editor and
everything it talks to sit under one path.

| Moves with `backOfficePath` (`/crombolo` here) | Stays put |
| --- | --- |
| the SPA shell and its routes (`/crombolo/section/…`) | the Delivery API, at `/crombolo/delivery/api/v2` wherever the back office is: it is public, and a site that locks its back office down must not cut its apps off |
| the login page and its assets | Umbraco's own paths, which keep answering: `/umbraco/management/api/v1/**`, `/umbraco/serverEventHub`, `/umbraco/PreviewHub`, `/umbraco/delivery/api/v2/**` |
| static assets, `/crombolo/backoffice/<hash>/…` | external sign-in callbacks, at `/umbraco/management/api/v1/security/back-office/external/<id>/callback`, so a provider's registration never changes |
| our own plugin, `/crombolo/crombolo/…` | the remote protocol, at `/crombolo/remote/v1` wherever the back office is (`REMOTE_API_PATH`); before 0.68.0 it was at `/umbraco/remote/v1`, where nothing answers now |
| `logout`, the SPA's own route | |
| the Management API, `/crombolo/management/api/v1/**`, its security endpoints and graphics included | |
| the hubs, `/crombolo/serverEventHub` and `/crombolo/PreviewHub` | |

The fixed paths sit under `/crombolo` too, so a proxy that hides the back
office by blocking all of `/crombolo/*` cuts off the Delivery API and the remote
with it. To lock the editor down alone, move `backOfficePath` and block that.

**How the client follows.** The vendored client and its contract name
Umbraco's paths. Two pieces make the move:
- **The client's modules are rewritten as they are served**
  (`rehomeClientModule`, `backoffice-host/src/static.ts`). Its request
  addresses move to the back office's path, and the rewritten text is cached.
  This needs no new build of `@crombolo/backoffice-dist`, and an older
  installed copy is rewritten the same way.
- **The server routes a request on the new paths as the contract names it**
  (`contractPathFor`, `server.ts`). A `Location` it answers with points back at
  the path asked on, and the served contract (`…/management/api/openapi.json`)
  lists the paths the site answers on.

The constants and helpers live in `packages/core/src/api-paths.ts`. The vendored
manifest's asset paths are rewritten from the literal the vendor script bakes in
(`VENDORED_ASSETS_PATH`) onto the configured `assetsPath` — keying that rewrite
off `virtualDirectory` silently breaks the import map the moment the editor
moves.

### Replacing a core extension

`packages/backoffice-host/plugin/umbraco-package.json` is our own manifest. Its
entries name their modules under the `/crombolo-plugin/*` placeholder, which
`collectManifests` rewrites to `pluginPath` — `/crombolo/crombolo/*` by default —
so the manifest on disk need not know where the editor is mounted. To put
something of ours where one of Umbraco's
extensions was, the manifest entry names it in `overwrites`: the Content section's
home dashboard (story 288) declares `overwrites: ['Umb.Dashboard.UmbracoNews']`, the
place Umbraco's news dashboard held there before that package stopped being vendored.

**Home (stories 236, 288) is not in a section.** The fork reads a `homeView`
extension and routes it at `home`, ahead of the sections, for a user with Content,
so it is where signing in lands: the client goes to its first route. No section grant is
involved. The header's logo is a link to the root, which lands in the same place, and
for someone without Content that is their first section. The version and system details
are a box on Home, whose All details opens the client's own dialog.

Every trail in Settings starts at Home, and its landing page has one too.

**Each place under Content is a grant of its own (story 385),** reversing story 322's single
Settings grant: Pages (`pages`), Media (`media`), Inbox (`workflow`), Structure (`structure`),
Code (`components`) and Forms (`forms`), each needing Content as well
(`placesRefusal` in `packages/core/src/sections.ts`, refused by the Management API's group save, the
command line's group commands and group files). Structure opens content, media and member types,
data types, blueprints, languages and workflow set-up; Code opens templates, partial views,
stylesheets and scripts; Settings keeps its tools and opens neither (`api-management/src/authorization.ts`).
Workflow set-up, which a group could hold alone between stories 296 and 322, is read and dropped
(`RETIRED_SECTIONS`). Migration 083 gave every stored group what it could open before.

**Content is what a workspace holds (story 419).** The places are Pages, Media, Library
(`library`), Translation (`translation`), Structure, Code and Forms: the same set a workspace
holds, a change carries and a locked site refuses. The Inbox (`workflow`) is no longer one: a
request is made against Main, so it is a section of its own with a header tab, after Content.
Languages are Translation's, beside the dictionary, and a language write needs `translation`
where it needed `structure`. Migration 098 gives Content to each group holding Library or
Translation without it, and Translation to each holding Structure without it, so nobody loses
what they could open; the seeded Translators group holds Content too.

**Each place has an address under Content (story 385).** The fork's sections can live at a
pathname with a slash in it: Media's is `content/media`, and the sections' routes are matched
longest first so `section/content` does not take `section/content/media/...`. Structure and Code are
sections of their own at `content/structure` and `content/code`, which the plugin registers, with
the Settings layout (`settings-section.js`) drawing each with its tree beside every page and their
sidebars (`Crombolo.SectionSidebarMenu.Structure` and `.Code`) on Umbraco's menus. The editors of
their types and files build their addresses from `UMB_STRUCTURE_SECTION_PATHNAME` and
`UMB_CODE_SECTION_PATHNAME`, as Settings' build theirs from `UMB_SETTINGS_SECTION_PATHNAME`; any
section opens any entity's editor at `workspace/<entity-type>`. Forms is at `content/forms`,
Library at `content/library` and Translation at `content/translation` (story 419, in the fork's
section constants); the Inbox is at `inbox` (story 595). Old addresses redirect: `section/media`,
`section/forms`, `section/library`, `section/translation`, `section/workflow`,
`section/approvals` (the live side's too) and `section/content/approvals` in the fork's `moved-sections.ts` (the last routed ahead of Content's,
which would otherwise take it), and Settings' old Structure, Code, Forms, Workflows and editor
addresses in its layout. Workflows are a Settings card since story 674: Settings' `workflows`
and Components' `section/content/structure/workflows` open `dashboard/workflows`.

**Code is a row of Components, not a tab (story 524).** Components' tree is, in order,
Content types, Forms, Shared code, Media types and Data types
(menu-item weights on `Umb.Menu.StructureSettings`); Workflows, its last row until story 674,
is a Settings card; the three type rows are ours since
story 525, in place of Umbraco's trees (`schema-as-code.md`). Shared code (`shared-code.js`) is a
row of ours that draws Umbraco's own menu `Umb.Menu.Templating` beneath it: Main
components, Stylesheets and Scripts, each opened, made, renamed and deleted as before. It
is shown with Code (`Crombolo.Section.Code`), which stays the permission that changes
code.

**Every row has its own icon and a count (story 532):** every item in every folder below it,
folders left out. The type rows and Forms (`definition-tree.js`) count the tree
they loaded. Shared code adds up the `count` its three trees' roots answer with
(`shared-code-count.js`), and Document Blueprints, Umbraco's own row, takes its icon and the
`count` of its root's answer in the fork (`document-blueprint-tree.repository.ts`), where a
tree root given a `count` draws it beside its name. The server walks the tree to give it
(`file-systems.ts`, `document-blueprint.ts`), so it counts what the tree shows, a workspace's
included, and in Shared components leaves out the definitions listed in their own rows.

**Shared components start in `components/shared/` (story 538).** The tree's root is that
folder: its files at the top, and what is made at the root is written there, the folder made
if need be. Nothing else under `components/` is listed, so the type folders, and `forms/`
are edited from their own rows; a form from its
Template tab. The file API's paths stay relative to `components/` (`/shared/layout.tsx`),
so links, pickers and editors are unchanged; the tree only places what is in `shared/` at
its root (the `top` argument of `registerFileSystemHandlers`).

The Code section stays registered: someone with Code and not Components opens it as
their Components, and for everyone else its addresses, `section/content/code/...`, open the
same file under `section/content/structure/...` (`#leaveCode` in `settings-section.js`). None of the places has a header tab (`CROMBOLO_NO_TAB` in the fork's
header sections). Translation's sidebar has the dictionary, then Languages
(`Umb.SidebarMenu.Translation.Languages`). Pages has no
section manifest: without the grant, Content draws no page tree (a condition on
`Umb.SidebarMenu.Content` in the fork).

**Modules (story 292)** are `.ts` files in the components tree, served by `createComponentsPort`.
The create menu is built from `entityCreateOptionAction` manifests, not the unused options modal.

**A session that has ended (story 291)** is `session-guard.js`, which wraps `window.fetch` for
the plugin's own requests: a 401 renews the session or opens the sign-in dialog, and the
request waits and is sent again. The client's calls have their own queue and are left alone.

**The menu under Content (story 289)** is `content-strip.js`: Pages,
Components (once Structure, story 522; Code's alone since 854), Media, Library and Translation, each at its address under Content
(story 385), for whoever holds each, and nothing for someone with one; then Workspaces, the switch and what
publishes the workspace the tab is in ([`workspaces.md`](workspaces.md), "In the back office"). It is a row of its own under the header, which the fork draws and a
`backofficeEntryPoint` defines, shown wherever one of them is open;
`--crombolo-content-strip-height` makes room for it. It raises `crombolo:mark-section` to keep
Content's tab marked. Settings has no Build group.

**One language for Content, Media and Library (story 581)** is the last thing in that menu
(`language-picker.js`), in place of the content tree's own picker. Trees, lists and the open item
follow it, and it follows an item's *Languages* list (`language-follow.js`, by the rules in
`language-model.js`). In Components, Translation and Workspaces it says *All languages* and is
disabled, the choice kept; a site with one language has none. Changing it with something unsaved
asks first.

**Media by language (story 581)** is Umbraco's own media parts, each extended and registered in
its place by `media-languages.js`: the tree, grid, table and *Sort children* (`media-language-list.js`), an item's
workspace, which sends only the languages edited (`media-language-workspace.js`), its *Languages*
list (`media-language-split-view.js`), its file (`media-language-file.js`), the picker on a page
(`media-language-picker.js`) and a media type's *Languages* settings (`media-language-type.js`).
An item missing from the language shows its default language's name in brackets.
*Save* waits for a file that is on its way (story 1355): the file's field tells the item's workspace, which holds the save until the upload has
ended, however it ended (`uploads-under-way.js`). Umbraco's own upload fields don't tell it yet (story `1356`).

**A member type's sensitive field (story 854)** is drawn read only for whoever is outside the *Sensitive data* group.
The fork's design editor asks `umbCromboloHooks.keptPropertyTypes` (`sensitive-fields.js`) which fields and why; they are
those of `sensitive-fields-model.js`. The server refuses the change whatever it shows.

Forms is a node in Components, below Data Types: a `menuItem` whose element is
`definition-tree.js`, told which tree by `meta.kind`. It lists the forms by their
files, `?file=forms/tableBookings.tsx` (story 747). Components' layout routes
`section/content/structure/forms`, and Content types' list at
`.../content-types`, so the tree stays on screen. The section's alias is
`Crombolo.Section.Types` (story 663), and its address is as it was.

**Workflows are a Settings card (story 674),** `Crombolo.Dashboard.Workflows` at
`section/settings/dashboard/workflows`, shown to everyone with Settings, its element the
designer (`workflow-designer.js`): the list, with *Create workflow* for someone who may change
them, and each workflow's editor at `?workflow=<alias>`. Nothing of `components/workflows/` is
in the Components tab: Main's components routes neither list nor read it and refuse a write
there (`withoutFolder`), and a workspace's never hold it. The designer's calls carry no
workspace header.

A page's and a Library item's History tab (story 592) is `history-tab.js`, a `workspaceView`
on `Umb.Workspace.Document` and `Umb.Workspace.Element`; `history-views.js` excludes
Umbraco's History box from their Info views and media's. The tab reads
`<backoffice>/crombolo/api/history/`, the remote protocol's history routes mounted for the
back office's session (`createUndoRoutes`, `remote-undo.ts`): a page's or item's history by
language, a compare, and a restore. It reads the whole history and pages it itself, five entries
a page, a publish being one (story 714). Its workings, the list, the word diff and what a
restore sends and warns of, are `history-model.js`, tested on their own.

A media item's (story 846) is `media-history-tab.js`, with `media-history-model.js`, on
`Umb.Workspace.Media`. It reads `<backoffice>/crombolo/api/media-history/<item>/`, the remote
protocol's routes for one item, and draws a picture for each version, an open workspace's own
too (story 866), or an icon where one can't be shown.

Its restore buttons are in the workspace's footer. The open tab says what they are in
`history-bar.js`, by the item's key; the workspace action `history-actions.js` draws them; and
the condition `Crombolo.Condition.HistoryOpen`, appended to the Save, Save and preview and Save
and publish actions with `match: false` (`history-views.js`), keeps those off while it is open.
It is appended too to the buttons that take their place in a workspace and where a workflow
covers the item in Main (story 867): a new one is named in `SAVING_ACTIONS` too, which
`tests/history-tab.test.ts` checks.

A page's template is its type's (story 498). The page's Info names it and, for those who may
change it, offers "Edit template", which opens the type's Template tab: the fork asks
`umbCromboloHooks.typeTemplateHref`, which `type-tabs.js` answers from the type's files, asking for
them only for someone who may open Components (story 1217).

The Inbox is the section `Crombolo.Section.Approvals`, its tab after Site. It is no area a group holds (story 854): the current
user's `allowedSections` has it for whoever `seesInbox` (`ports.ts`), as [permissions](permissions.md#the-inbox) says. It has no sidebar (story `632`): `inbox-view.js` is the list with its pills and filters,
`inbox-item.js` the chosen item beside it, and `inbox-model.js` the address, the pills and the rows.
The forms its filters offer are asked for only for someone who may read form entries (story `1217`).
The views `approvals`, `entries` and `received` in the manifest are addresses from before, which open the
same element.

Insights is the `insights` section, after the Inbox (story `603`): `insights-tree.js` is its sidebar
and `site-searches-view.js` its list ([`search.md`](search.md#what-visitors-search-for)). The current
user's sections leave it out while searches are not counted. Where site search takes synonyms, each
row links to the Synonyms tab of Settings → Search (`synonyms-view.js`, story `596`), which is shown
only then.

A tab's count is the fork's `umbCromboloHooks.sectionCount(alias, side)`, asked again on the
`crombolo:section-counts` window event. `inbox-count.js` answers it for the Inbox, and raises
`crombolo:inbox-changed`, which the Inbox's own screens follow.

`umbCromboloHooks.propertyMark({ alias, name, culture })` answers an element the fork puts
beside a field's name in an item's editor, kept while the field and its language stay the
same. `comments.js` gives the comment mark (docs/comments.md).

Content's home dashboard opens the first page the user can see, by asking for the
tree's root, and replaces the address so the back button leaves the section.

Prefer that to the registry's `exclude()` or `unregister()`. `overwrites` is
resolved by the extension initializer as it reads the manifests, whereas the
registry calls mutate it after the fact — and changing the registry once the
backoffice is rendering makes every open section re-evaluate its extensions,
which made open sections throw inside Umbraco's code when the TSX editors were
re-registered at runtime. They are seams in the fork now (`umbCromboloHooks`).

The exception is an extension the client *counts* rather than renders. Because
`overwrites` is resolved by the initializer, `umbExtensionsRegistry.byType()`
still reports both the replacement and the extension it replaces. Where that
count is a decision, the manifest has to be gone rather than overwritten:
`app-auth.controller.js` reads `byType('authProvider')` and skips its sign-in
screen entirely when exactly one provider is registered, so `branding/sign-in.js`
unregisters Umbraco's provider and registers ours in its place — an `overwrites`
manifest would leave two in that list and reinstate a screen signing in does not
show. `branding/components-tree.js` is the other one, for a different reason it
documents itself.

### The view editor's TSX dialect

Umbraco's template and partial view editors are `umb-code-editor` with
`language="razor"` written into the element's own template, and monaco has no
`tsx` language to swap it for. So `tsx-editors.js` configures the dialect rather
than registering one, through the fork's `viewEditor` seam, which the code
editor asks as it opens. In three parts:

- **The mode stays monaco's `typescript`.** TypeScript's worker attaches only to
  the `typescript` and `javascript` modes, and that worker is where every
  completion, hover and error comes from. A `tsx` language of its own would
  tokenise correctly and then be ignored by it.
- **Its grammar learns JSX.** monaco's `typescript` highlighting has no rules for markup, so
  `tsx-highlighting.js` adds states for tags, attributes and `{…}` to it, once, after monaco has
  set its own. A name with `<` straight after it is read as a type argument first, since the
  grammar cannot look back to tell `useState<string>` from a tag.
- **Its colours are fuller** (story 455):
  - The grammar also gives functions, constants, components, the braces around a JSX
    expression and a template string's `${…}` tokens of their own.
  - The fork's `codeEditorThemes` seam adds `code-editor-themes.js`'s rules to Umbraco's
    `umb-light` and `umb-dark`. The code editor defines its themes each time one opens, so
    the seam publishes them in there, after Umbraco's own rules.
  - Tailwind's classes are coloured by decorations, from the class list: the server marks
    the site's own, those Tailwind's own stylesheet alone doesn't make. Their styles go in
    the editor's own shadow root.
  - Highlighting by TypeScript's own classification is not done: monaco's worker, as
    vendored, doesn't expose `getEncodedSemanticClassifications`.
- **The model is named for what it is.** TypeScript decides whether a file may
  contain JSX from its *file name*, and the model monaco creates for itself is
  `inmemory://model/1` — under which every tag in a view is a syntax error. The
  model is replaced by one at `file:///components/view-<n>.tsx`, mirroring `components/` on
  disk so that a view's import of its type's file resolves in the editor the way it
  resolves for `tsc`.
- **The types are served, not guessed.** `GET
  <backoffice>/crombolo/api/editor-types` (signed in) returns the sources of
  `@crombolo/crombolo` and of the three packages it re-exports to a site's code, `render`, `core` and
  `common` (story 760), with React's and CSS's types under them, and the site's type files and components,
  read fresh on every request. The call names the tab's workspace: in one, the types and components are
  the workspace's (story 1357). The packages ship their sources, so they cannot drift. Each is laid out as it is
  installed, `file:///node_modules/@crombolo/<name>/`, which is where TypeScript's own
  directory-index lookup arrives from a bare `import … from '@crombolo/crombolo'` or
  `'@crombolo/crombolo/server'`: no import map, and no `paths` entry, because the
  editor has neither a base URL nor a working directory to resolve one against.
  - **Untyped still:** what only `@crombolo/server` or `@crombolo/data` holds, such as `JobInfo`, as jobs
    and events are written in the site's configuration, which this editor does not open. Node's own
    globals, such as `process`, are underlined.
  - **Its size:** 2.13 MB, 404 KB gzipped, fetched as the first editor opens and again only when it
    changes, by its ETag. Before story 760 it was 1.72 MB and 291 KB.

The compiler options are `apps/site/tsconfig.json`'s — `jsx: react-jsx`,
`jsxImportSource: '@crombolo/crombolo'`, `strict`, `allowImportingTsExtensions`,
`moduleResolution: bundler` — so that what the editor underlines is what `tsc`
would report. `bundler` is passed as its number, `100`: monaco's editor-side
`ModuleResolutionKind` names only Classic and NodeJs, because the enum predates
the option, but the worker's own TypeScript knows it and monaco passes compiler
options through untouched. `tests/editor-types.test.ts` lays the served
declarations out as the editor does and type-checks a view in them with the
repo's own compiler, so the layout and the options are held to something
stronger than a source-level guard.

monaco is imported when the first view opens rather than at boot: it is several
megabytes and most sessions never open one. If that import or the types request
fails, the editor still opens on Umbraco's own terms, without the dialect.

A dashboard element must extend **`UmbLitElement`**, not Lit's `LitElement`.
Umbraco uses a dashboard as a controller host; a plain element renders nothing
and the console reports `controllerHost.provideContext is not a function`.

### A component's code editor

Every kind of component opens its code the same way (story 759): the name above, the editor
edge to edge in its column, one panel at its right, and Save below. An action module, a form, and a
type's Template and Source, put theirs in one element, `crombolo-code-layout` (`code-layout.js`):

```js
html`<crombolo-code-layout .heading=${'Form'}>
  <div slot="panel">…</div>
  <umb-footer-layout slot="foot">…</umb-footer-layout>
  <crombolo-type-file-editor …></crombolo-type-file-editor>
</crombolo-code-layout>`
```

- **`heading`** names the panel, and its button: "Hide the form panel", "Show the form panel". With
  none there is no panel: a type's Source, a new action, a template whose type has no properties and
  which uses no action.
- **`foot`** is for a screen with no footer of its own. In a workspace view, Umbraco's is below.
- **The order in the page** is the panel, the foot, then the editor, which keeps Tab for indenting.
- **Its height** is its place's, which must have one. The editor takes it through
  `--crombolo-code-height`; without the layout an editor keeps the height it had.
- **Open or closed** is one answer for every kind, kept in the browser (`crombolo.codePanel`,
  `code-panel.js`). Until someone has chosen, it is open where it fits. In a column narrower than
  760px it opens over the editor, which keeps its width.

An action module's panel follows its code as it is typed (`actionsAsEdited`): an action taken out
goes and one added is listed by its id. What uses it and what it has intercepted are the server's to
say, and come once it is saved.

A form's panel (`form-editor.js`) is what the server reads of the file, asked again as it is typed
(`POST …/crombolo/api/site-forms/file`): [`forms.md`](forms.md#new-form-story-747).

Shared code opens in Umbraco's own editor, which fills its column in the fork and has nothing for a
panel, so it needs no more. A File's body and a workflow's source are not
components' editors, and are as they were.

### The page's editor in the preview

*Edit* in Page tools (story 582) is the page's own editor, not a copy of it: the back office opened in a frame inside the panel, at
`section/page-editor/document/edit/<key>` (`element` for a Library item), with nothing around the editor. The fork of
Umbraco's client is as it was.

- **`page-editor.js`** registers the section, and only in a frame at that address: nowhere else is there such a section. It
  leaves out *Save and preview*, and hides the back office's own frame.
- **`page-editor-screen.js`** draws Umbraco's `umb-workspace-editor` with its fields and buttons and none of its header and views.
  A block that would open in a side panel opens in the page's place: its form has a modal manager of its own, which opens blocks
  there (`page-editor-block.js`, `page-editor-layer.js`) and gives everything else to the back office's.
- **`page-editor-opening.js`** goes to a field, a step at a time: the page, its language, each block down to the one asked for,
  the tab, the field. A block's address names its place in its list, so that is looked up in the value as it is open.
- **`page-editor-field.js`**, a `propertyContext`, scrolls to the field, marks it and puts the cursor in it.
- **`page-editor-told.js`** is how it and the panel speak, by `postMessage`, each hearing only the other's window on its own
  origin. A page, its blocks and fields are named by their ids.

### Side panels

Umbraco's shell has no slot beside main, so the fork of Umbraco's client (story
`235`) adds one (story 182):
- **Where:** `umb-backoffice` renders `<crombolo-side-panel-host>` after
  `umb-backoffice-main`.
- **Layout:** a grid, with the header across the top, then main and the panel
  side by side.
- **Defining it:** the `Crombolo.EntryPoint.SidePanels` entry point
  (`plugin/side-panel/host.js`). Until then the host is an empty element.
- **Outside the router,** so navigation leaves the panel alone.
- **Tests:** `tests/side-panel-plugin.test.ts` reads the served shell for the
  host and the grid.

The rest is ordinary extension machinery:
- **The panels:** `sidePanel` manifests, read with an
  `UmbExtensionsElementInitializer` (conditions included).
- **The control context:** `Crombolo.Context.SidePanel`, a `globalContext`
  (`side-panel/context.js`).
- **The toggles:** header apps that the host registers for panels asking for
  one (`side-panel/toggle.js`).
- **The rules:** the width limits, docked or sheet, and what is remembered,
  all in `side-panel/layout.js`.

### Settings

Settings opens on a page of cards, grouped Build, Site, Health, History,
Developers (Extension insights), Extensions (Bundles, story 238), Other, and a
group per bundle (story 234). A tool opens alone, headed by a link back; Structure and Code
each open their own tree, which shows only beside the editors it opens.
- **The layout:** `plugin/settings-section.js`, drawn for `Umb.Section.Settings`
  through a `sectionLayout` manifest (`Crombolo.SectionLayout.Settings`). The
  fork's `umb-backoffice-main` takes a section's element from such a manifest,
  and `umb-section-default` when there is none. Settings keeps its alias, so
  every dashboard, menu and condition naming it still matches.
- **Why a manifest:** a package's manifests are registered before any section
  is drawn (`app.element.ts`, `#loadedGuard`), so a page opened straight at
  Settings gets the layout first time. An entry point runs too late for that,
  and the back office does not rebuild a section's route when its manifest is
  registered again.
- **The cards:** `plugin/settings-cards.js`, pure, with
  `tests/settings-cards.test.ts`. They come from the dashboards and Advanced
  menu items the user may open, each with Crombolo's group, title and line; a
  dashboard without them, such as a bundle's, goes under Other by its own label.
- **A card that needs a secret:** a card whose feature needs a secret that is not
  set carries the warning icon and a short reason (story 602). The server says
  which, from `GET <backoffice>/crombolo/api/settings-attention`
  (`settings-attention.ts`), and `crombolo status` lists the same under
  `attention`. Each connector gives its own reason through `missing()`, so a new
  one marks its card without the card code knowing it. Today: E-mail ("E-mail is
  not set up"), Search ("Search needs an API key", Typesense with no key),
  Commerce ("Commerce needs an access token", Shopify missing a token), Analytics
  ("Figures need an API key", a tool named and its key not set) and Trusted
  signers ("Signing needs a secret key", no `CROMBOLO_SECRET_KEY`).
- **Addresses:** `dashboard/<pathname>` and `workspace/…` are as before;
  `structure` and `code` open the trees; `dashboard/welcome`, Umbraco's welcome,
  which the fork deletes, opens the landing page.

### Service accounts

A Settings card in People, for administrators alone (story 433): the API users other systems
and the site's own code sign in as. `plugin/service-accounts.js`, its words in
`service-accounts-words.js`, over `<plugin>/api/service-accounts` (`packages/server/src/service-accounts.ts`).

- **What each is for** comes from the config the server started with: `content.actAs`,
  `members.actAs`, `users.managedBy` and `groups.managedBy` name client ids, said in words.
- **A client id and its secret are made by the server** and shown once. Replacing a secret
  keeps the old one working for a day or a week if asked, so whatever uses it moves with no
  gap (`old_secret_hash`, `old_secret_until`). Removing a client id ends its sessions.
- **Last used** is per client id, moved by a token issued with it and by the site's code
  acting as its account, written at most once an hour.
- **Taking away what the config names** (disabling, deleting, removing a client id) answers
  409 naming each use unless `?confirm=true`; the screen asks with `ask()` first. The
  Management API refuses those outright (`ServiceAccountInUse`). A used account may be
  deleted; the audit log keeps its name.
- **Users lists people.** For a person, the Management API's user lists leave API users
  out; an API user's client and integrations still see them. A link to an API user in
  Users opens its screen here (`service-account-redirect.js`). Anyone but an administrator
  is refused acting on an API user, and creating one.

### The two sides

A site that names its live site (`liveSite`, story 545, docs/configuration.md) shows it in the
back office as a second side: the same back office, address and session, this site's server
reading the live site as its client. Nobody signs in to the live site. Without one named,
nothing below shows.

- **The switcher** (`side-switcher.js`) is beside the logo: a `<nav>` of two links, each side's
  name from the setting ("This site" and "Live site" by default), the current one
  `aria-current="page"`. Each goes back where the person last was on that side, or to this
  side's start and their first live-side section. The live link carries the state last
  learned of the live site as words beside a mark (Answering, Not answering, Refused), and
  nothing before one is learned. Between the links goes an extension's label and link where
  one gives it. Where a host says this site needs attention (`attention`, story 830), a badge
  follows this site's name inside its half, a link of its own: the current side's outline
  goes round the name and badge together, `role="group"` named "<site>: <message>", a
  polite `role="status"` says it as it appears, changes or goes, and in a narrow window the
  badge is cut first. Its colours are `--crombolo-side-attention*` in `branding/theme.css`
  and `theme-dark.css`, and white, black and a black outline under High contrast. It shows only to someone who may open a section on the live side, by its own
  grant or the one it comes with (`allowedWith`).
- **Each side lists its own sections** (`meta.cromboloSide`, `sides.js`). A section Umbraco
  registers in code takes its side from a `cromboloSectionSide` entry the server serves for it
  (`forSection`, `meta.cromboloSide`), which the plugin applies. Members is on the live side alone, at `live/section/member-management`; `section/member-management/...` and
  the links Umbraco builds there forward to it. A section on both sides holds each side's own
  data, one grant.
- **Its own colours.** On the live side the header, its tabs and the row under it take the
  `--crombolo-live-*` tokens (`branding/theme.css`, `theme-dark.css`) under
  `:root[data-crombolo-side='live']`: a deep teal, dark where this side is white, and a night
  teal beside this side's cocoa in the dark. `tests/theme.test.ts` checks their contrast.
- **No workspace there.** The row under the header has no workspace switch and says
  "Changes here take effect at once. Pages, media and settings are changed on This site.",
  the name linking back (`content-strip.js`). No request made on the live side carries
  `Crombolo-Workspace` (`workspace-client.js`), and an extension's screen
  requests there carry `Crombolo-Side: live`, so its handler is told (`ctx.side`).
- **What the live site is asked, and when** (`live-site.js`): loading the back office reads
  `GET <backoffice>/crombolo/api/live-site`, what this site last learned, which sends the live
  site nothing. Opening a live-side section checks it (`POST …/live-site/check`), one answer
  shared for 2 seconds by what opens together; Try again checks afresh.
- **Read again** (story 829, `live-site-asks-model.js`): where a live site is named, the same
  `GET` is made again as the tab shows, after a publishing call (`crombolo:published`), as
  anyone puts a page live or takes one down (the server event `Crombolo:Published` `Changed`,
  which names nothing: raised once a commit by the document event sink for a publish of each
  kind and an unpublish, never a save, `content-events.ts`), as the Inbox changes
  (`crombolo:inbox-changed`), on moving to another section, and every five
  minutes while the tab shows; never while it is hidden, and at most once in 30 seconds, one
  asked for sooner made once the time is up. Never the check. A read that fails, answers
  nothing or is overtaken by a newer answer leaves what is shown; otherwise the switcher, its
  mark and the Inbox's count follow it in place (`liveSiteState`).
- **An extension asks for it sooner** (story 859) by raising `crombolo:live-site-changed` on
  `window`, with no detail, once what its `liveSite` answers has changed
  ([`extensions.md`](extensions.md), "The live site"). The same `GET` is made at once, or 2 seconds
  after the last read; the many raised in that time are one read, and one raised while the tab is
  hidden is read as it shows. The person's own Inbox count is not read. The other causes keep their
  30 seconds.
- **One page while it does not answer** (`live-site-away.js`): in place of any live-side
  section, the live site's name and that it isn't answering (or turned this site away), the
  reason where one is given, Try again, and an extension's action as a link. Once a check
  finds it answering, the section opens in its place. It replaces 461's own not-answering
  screens in Members, which are gone; the Members section keeps its line on where members
  are kept, and the warning before a group is renamed where that site is before 0.115.0.
- **Live Content and Live Media** (story 546, `live-content-section.js`): the live site's
  pages and media as published there, read-only. `Crombolo.Section.LiveContent` (tab
  "Content", `live/section/content`) and `Crombolo.Section.LiveMedia`
  (`live/section/content/media`) are on the live side alone and come with Content's and
  Media's grants (`allowedWith`). As on this side, Media has no tab of its own (the fork's
  `CROMBOLO_NO_TAB`): the row under the header offers Content and Media, before 545's line,
  to whoever may open both, and the Content tab stays marked there (`content-strip.js`). `live-site.js` registers them, with their layouts, only
  where a live site is named, since without the switch's hooks they would be sections of this
  side. This side's Content and Media keep their addresses: a path a section on each side
  holds is this side's, and is not forwarded. The switcher opens the live side at the
  heaviest section the person may open, Content before Members.
  - **The tree** (`live-tree.js`) starts at the person's roots (`live/content/roots`), reads
    each level as it opens, 50 at a time with Load more, and finds pages through the live
    site's search and media by name. A page not published there is listed, marked so; a row
    also says Newer here, Changed there or Removed here.
  - **An item** opens at `…/item/<key>` (`live-item-view.js`): its name and type, how it
    differs from this side as one line linking here (Newer here, in a workspace or change;
    Changed on the live site; Removed on this side), "Live since <date>, in <change>", its
    values as text with a tab per culture, and its history there, the live version marked.
    A media item shows its file at a width through this site, Made on the live site where it
    was, Download and Open on the live site. Open on this side goes to the same key here.
    Nothing there saves, publishes, moves, deletes or uploads.
  - **Every read goes through this site**, `GET <backoffice>/crombolo/api/live/…`
    (`live-reads.js`), which checks the person's rights here before answering.
  - **The frame** (`live-frame.js`) is shared by every live section that shows what the live
    site holds: sidebar and page, the page alone (`single`), or a section that lays itself
    out (`bare`, the Inbox). A view sends a failed read up
    (`tellProblem`); a live site whose release lacks what is read (409
    `needs-newer-release`) is said in its own words in place of everything, and a read that
    fails otherwise checks the live site afresh and shows the away page above if it no
    longer answers.
- **The Inbox on both sides** (story 547): with a live site named, `Crombolo.Section.Approvals`
  is `both` (`LIVE_SITE_SECTIONS`), at `section/inbox` and
  `live/section/inbox`. `live-site.js` registers its layout then (`approvals-section.js`):
  Umbraco's own section on this side, and the same in the live frame (`bare`) on the live
  side. The list and the chosen item read
  the side from the address: this side's requests and own entries
  (`<backoffice>/crombolo/api/form-entries`), the live site's entries on the live side
  (`…/api/live/form-entries`), whose failed reads go up to the frame. Approvals and comments
  are this side's alone. A live site from before story 632 is read through `review` and one
  form's entries, as it was (`inbox-client.js`). Only someone holding Form entries is offered
  it on the live side (`meta.cromboloLiveNeeds`, and `mayOpenLiveSide` on the server).
- **The switcher's mark** (story 547): the live entry shows how many entries wait on the live
  site for this site's account (`toReview` in `GET/POST …/live-site`), from the last status
  check or live inbox read, while it answers and only above 0.
- **Received files** (story 548): the live side's Inbox lists the files the live site
  received under its *Received files* pill (`received-files-view.js`): files sent with
  its form entries and media made there, newest first, filtered by where they came from
  (everything, sent with forms, a form, made on the live site). Each row gives the name, where
  it came from, when, its size and type, a picture's preview, and each earlier copy here
  ("Added <date> by <person>, to <folder>", linking to it). **Download** streams it through
  this site; **Add to Media** opens a folder picker in the row (`library-folder-picker.js`,
  this side's media folders as the tab's workspace holds them, read from the Management API
  with this side's `Crombolo-Workspace`) and makes a copy. A media item made on the live site
  offers the same Add on Live Media's item view, with its earlier copies.
  - **This side's routes** (`live-received.ts`) are `GET <backoffice>/crombolo/api/live/received`
    (`from`, `form`, `skip`, `take`), `…/received/{id}` and `…/received/{id}/file`, passed to the
    live site's `received-files` ([remote protocol](remote-protocol.md)) as the person. Seeing
    them needs Form entries for a form's files (and See sensitive answers for a sensitive
    field's, which are not even asked for without it) or Media, browsed by `chain` as Live Media
    is. Each file gains `added`, its copies from this site's audit.
  - **`POST …/live/received/{id}/library` `{ folder }`** is the one write on the live side, and
    it writes this site only (lock class `content`). It needs Media and the right to make media
    in the folder, and goes where an upload by the person goes: in the workspace the request
    names (`mine` where the site requires one, opened at their first change), else Main. It
    reads the file `for=library`, so the live site audits who copied it, makes the media item
    (its type by the file's extension, as an upload's), audits "Added to Library from the live
    site" here naming the person, the live site, the source and the folder, and answers `{ key,
    name, folder, link, workspace? }`. The copy keeps no tie to the original; a file may be
    added again. Nothing is copied any other way.
- **Custom tables on both sides** (stories 549, 855): `Crombolo.Section.Tables` ("Custom tables", `section/tables`;
  `section/data` opens it too, `movedPath` in `content-strip-items.js`) lists the
  site's own tables and its extensions' (`data-section.js`, its model `data-model.js`), grouped
  by owner and then by who writes them, made here or written on the live site, beside the
  table the address names (`…/table/<owner>/<table>`) as rows (`data-rows.js`): newest first,
  50 a page with Newer and Older, sorted by a column's heading, filtered on one column. A
  hidden column says Hidden in each cell and cannot be sorted or filtered by; a table shown
  only by its count says how many rows it holds. With a live site named it is `both`
  (`LIVE_SITE_SECTIONS`), one grant: this side reads `<backoffice>/crombolo/api/data/…`, the
  live side `…/api/live/data/…` (`data-client.js`) in the live frame (`bare`), its failed reads
  going up to the frame, while a refused sort or filter, or a table not set up yet, is said in
  place. Holding Custom tables opens the live side (`mayOpenLiveSide`).
  - **This side's routes** (`data-api.ts`, `site-tables.ts`) are GET only, under that
    grant: `data/tables` and `data/tables/{owner}/{table}/rows[?skip&take&sort&dir&filter&value]`,
    personal details hidden from whoever may not see them, and audited when shown; `live/data/tables` and `live/data/tables/{owner}/{table}/rows` pass to
    the live site's `site-tables` ([remote protocol](remote-protocol.md)) as the person, with
    `Crombolo-Sensitive: true` only for someone who may see them here (*See personal
    details*, the Sensitive data group, or an administrator), and this site's name for the live
    site's audit.

## Accessibility

Crombolo's own screens are checked by axe in every theme (story 275; how to run it in
`docs/testing.md`, "The accessibility sweep"). They meet WCAG 2.2 AA there, with no serious or
critical finding. The last run, for 1.0, also found no moderate or minor ones.

- **Names:** a tree row that holds things is named with its count, `Forms 1`, as it is seen. A
  choice of two or three, such as a picture's permissions or the Markdown preview's view, is a set
  of radio buttons (`choice-buttons.js`) rather than buttons inside buttons.
- **Colour:** Dark sets its own status colours (`theme-dark.css`): white on deeper fills, and text
  light enough on the night surfaces. Error text uses `--uui-color-danger-standalone`, the token
  meant for text, in every theme. `tests/theme.test.ts` checks each pair.
- **Keyboard:**
  - In the workflow designer, a focused stage moves with the arrow keys, 10px a step or 50px with
    Shift. Enter or Space chooses a stage, and draws from and to one once Connect stages is pressed.
    A focused arrow is removed with Enter, Space or Delete.
  - Each move is said through a visually hidden `role="status"` line.
- **Saving:** a refused save names its problems in an alert. A save is said by Umbraco's own announcer.

- **Every control is reached with Tab** and shows its focus, on every screen
  (`tests/browser/keyboard.sweep.ts`). A code editor keeps Tab for indenting, so a control
  beside or below one comes before it in the page, though drawn after it: a component's panel.

### Findings not fixed

Three, none in Crombolo's code nor the fork's. The sweep lets them through by rule, place and, where one is named, screen
(`KNOWN` in `tests/browser/accessibility.sweep.ts`):

| Rule | Where | Why it is not fixed here | Fix to offer upstream |
| --- | --- | --- | --- |
| `color-contrast` | `uui-input-lock`, a locked alias | drawn at 55% opacity by UUI's own input, from npm, not the fork: 4.48:1 in Light | to UUI |
| `color-contrast` | `umb-code-editor`, High contrast only | the code editor's own colours for markup, 3.99:1 | to Umbraco |
| `color-contrast` | *Choose* in `umb-input-entity-data`, a picker that is read only | it is disabled, and what can't be pressed needs no contrast; UUI draws a disabled button that has an address as a link without one, which nothing says is inactive: 1.63:1 in Light. Let through on the recycle bin's screens alone | `aria-disabled` on it, to UUI |

## Boot sequence the server must satisfy

From `apps/app/app.element.ts` `#setup()`:

1. **`GET /umbraco/management/api/v1/server/status`** → `{ serverStatus: "Run" }`
   (`Unknown|Boot|Install|Upgrade|Upgrading|Run|BootFailed`)
2. **`GET /umbraco/management/api/v1/server/configuration`** →
   `{ allowPasswordReset, versionCheckPeriod, allowLocalLogin, umbracoCssPath, signalR: { skipNegotiation } }`

   *If either of these fails the app hard-redirects to its error page.* They are
   the two boot-critical endpoints.
3. `GET …/manifest/manifest/public` (anonymous) — login-screen extensions
4. `GET …/user/current/configuration`, for whether someone is signed in and until when
   (a `401` here simply means "not signed in")
5. Route on runtime level: `Install` → `/install`, `Upgrade` → `/upgrade`,
   `Upgrading`/`BootFailed` → error, `Run` → the backoffice
6. `GET …/manifest/manifest/private` (authenticated)
7. `GET …/user/current` → `allowedSections[]`, `permissions[]`,
   `fallbackPermissions[]`, `languageIsoCode`, start-node ids + root-access flags,
   `hasAccessToAllLanguages`, `hasAccessToSensitiveData`, `isAdmin`,
   `avatarUrls[]`, `userGroupIds[]`
8. SignalR `/umbraco/serverEventHub` on authorization
9. Lazily `GET …/server/information` → `{ version, assemblyVersion, baseUtcOffset, runtimeMode }`

Sections the client expects to see in `allowedSections`: `Umb.Section.Content`,
`Umb.Section.Media`, `Umb.Section.Settings`, `Umb.Section.Users`,
`Umb.Section.Members`, `Umb.Section.Translation`, `Umb.Section.Library`.

## Auth contract

Single OpenAPI security scheme, `Backoffice-User`:

```
GET  /umbraco/management/api/v1/security/back-office/authorize
POST /umbraco/management/api/v1/security/back-office/token
GET  /umbraco/management/api/v1/security/back-office/keep-alive
GET  /umbraco/management/api/v1/security/back-office/signout
POST /umbraco/management/api/v1/security/back-office/login
POST /umbraco/management/api/v1/security/back-office/verify-2fa
POST /umbraco/management/api/v1/security/forgot-password{,/verify,/reset}
GET  /umbraco/management/api/v1/security/back-office/link-login-key?provider=
POST /umbraco/management/api/v1/security/back-office/{link-login,unlink-login}
GET  /umbraco/management/api/v1/security/back-office/ExternalLinkLoginCallback
GET  /umbraco/management/api/v1/security/back-office/graphics/{logo,login-logo,login-logo-alternative,background}
```

**A browser is signed in by a cookie alone** (story `277`), as Umbraco 19's client expects:

- `security/back-office/login` (and `verify-2fa`, and an identity provider's callback) starts a session and
  sets its httpOnly cookie. Nothing a script can read identifies the person: the client has no token, and
  `getLatestToken()` is deprecated.
- **Who is signed in, and until when,** is `user/current/configuration`, whose `timeoutUtc` is when the
  session ends if nothing is done. A `401` means signed out, and the client goes to the sign-in page with
  `?ReturnUrl=`, an address on this site only.
- **A session ends after 80 minutes unused** (`DEFAULT_AUTH_SETTINGS.sessionSeconds`). Each Management
  API call counts as use, written at most once a minute; what Crombolo's plugin asks on its own does not.
  `security/back-office/keep-alive` counts too, for the client's "Stay signed in".
- **The dialog shown when a session ends** (story `809`, `plugin/sign-in/`) takes the password itself: it
  posts to `login` and `verify-2fa`, as the sign-in page does through the same `requests.js`, then calls the
  client's `keepAlive()`, which reads the session back, checks it is the same person and tells other tabs.
  - `security/back-office/signed-in-with` says how the person signed in, `{ password, provider }`, to a live
    session only (`401` without one) and without counting as use. It is kept on the session, in
    `user_login_session.signed_in_with`; a way in that is now off is not said. The page asks as each session
    starts and keeps the answer in memory. Not known, the dialog opens the sign-in page in a pop-up.
  - `security/back-office/external-login?provider=` is where the client's pop-up starts a provider's sign-in,
    as Umbraco's does. It redirects to the provider's own start, coming back to `<backOfficePath>/auth-callback`.
  - *Not you?* asks what is unsaved by raising `beforeunload` itself, which the client's editors answer. A
    block's panel does not answer it, so changes typed there and not yet submitted are not counted, as when a
    tab is closed.
- A request that changes something is refused when it comes from another site, by the same cross-site
  checks as every cookie request.
- `security/back-office/authorize` only sends the browser to the back office, and `signout` ends the
  session and lands on `<backOfficePath>/logout`.
- **Tokens are for everything else:** the command line's device sign-in, API users and extensions' own
  clients, at `security/back-office/token`. A browser's client gets none there (`400`, `invalid_client`).
- API users authenticate with `grant_type=client_credentials`, their own
  `client_id` and secret, and receive a real bearer token with no refresh token
  — a machine client, not the SPA. Only an administrator adds a secret (Umbraco lets
  anyone with Users). Umbraco requires the prefix
  `umbraco-back-office-` here; crombolo requires `crombolo-back-office-`, since
  this one is a name an administrator types rather than anything the client
  sends. Migration 020 renamed existing credentials in place, keeping their
  secrets
- The contract marks `security/forgot-password`, `…/reset` and
  `security/configuration` secured, but Umbraco's `DenyLocalLoginIfConfigured`
  policy lets anyone through while local login is allowed, since the login page
  calls them before sign-in; the router does the same

## Authorization

Every Management API call is authorized before its handler runs, by one table
(`api-management/src/authorization.ts`) taken from Umbraco's controller
policies:

- **Sections.** Each area demands sections, any one of a set and every set:
  documents need Content; content types are readable from Content, Library or
  Settings but changed only from Settings; data types likewise; templates are
  readable from Settings or Content; media needs Media; the dictionary,
  Translation (its tree Translation or Settings); users and groups, Users;
  upgrades, the admin group. Trees that pickers open (documents, media) accept
  any section. The current user, user data, items, cultures and language reads
  need only a signed-in user.
- **Documents.** Each operation's verb on the node it names — Read to open,
  Create on the parent, Update, Publish (on the whole branch for publish with
  descendants), Unpublish, Delete and trash, Move plus Create on the target,
  Duplicate plus Create on the target, Sort on the parent and every child,
  Rollback, CultureAndHostnames and PublicAccess; the recycle
  bin's operations at the bin — and the node must lie at or below one of the
  caller's start nodes (the root and the bin need root access). Publishing
  checks the cultures too, against the group's languages. A missing node is not
  refused, so the handler answers 404 as Umbraco does.
- **Media** has two verbs of crombolo's own, since Umbraco has none:
  `Crombolo.Media.Read` to open an item, a folder's list view, the audit log or
  a binned item's original parent, and `Crombolo.Media.Update` for every change
  — create (folders too), save, validate, delete, trash, move, sort, and
  restoring, deleting or emptying the recycle bin. Media has no per-node
  permissions, so they are checked against the groups' fallback verbs, on top
  of start-node path access on the nodes the operation names. The media tree
  and items stay open to pickers, as for documents, and temporary-file uploads
  to any signed-in user: only the media call that uses the file needs Update,
  so the upload field on a document keeps working. The user-group editor shows
  both under Media, and the media library hides its changes from a user without
  Update (`plugin/media-permissions.js`). Every group that had the Media
  section was given both on upgrade (migration 045).
- **A Library folder** (story 635): a group given one sees, in the tree, its siblings and search, that
  folder, what is in it and the way down to it, and reads and changes nothing else; the recycle bin needs
  the whole Library, as Media's does. A group given the Library with no folder has all of it, when made
  and on upgrade (migration 135). A picker whose data type ignores start nodes still sees it all.
- **Blueprints** are in the Library, and need it. A group sees and changes those in its start folder
  and below alone (`start_blueprint_id`), and starts pages from those alone (story 989); one with none
  works with no blueprint, nor makes one from a page, though anyone in it who makes pages may start one
  from any blueprint.
- **Fields every language shares** (`changes_shared_fields`): on a type that varies by language, someone
  none of whose groups changes them has what they send for those fields put back to what was stored, and
  may still save and publish their own languages. Inside blocks too.
- **Languages** (story 862): a page's save may hold every language it has. Those someone may not edit
  are checked only where the save changes one, and stay as they are where it leaves one out
  (`inTheirLanguages`, `packages/content/src/operations.ts`), as a media item's do. Blocks held by another
  language count as changed in the form the editor sends them, so such a save is still refused there.
- **Elements** need the Library section and Umbraco's element verbs
  (`ELEMENT_RULES`), as documents need theirs: `Umb.Element.*` on elements, their
  versions, the bin and folders alike, since story 338 folded the folder verbs
  into the Library's. They are checked against the groups' fallback verbs,
  which is also what the client is told for every element: per-element
  permissions are not stored for checking yet.
- **Levels and the pruned verbs** (story 338). The group editor is the plugin's
  (`group-editor.js`): Access, Permissions, Exceptions, Data Transfer and
  People, where each kind of content is set as a level (`permission-levels.ts`
  in `@crombolo/core`, mirrored by `group-editor-words.js` and held to it by
  `tests/permission-levels.test.ts`). A level is only a way of writing verbs:
  the verbs are what is stored and checked. Story 338 took out
  `Umb.ElementContainer.*` (now the `Umb.Element.*` verbs),
  `Umb.Document.CreateBlueprint` (now Create), `Umb.Document.Notifications`
  (seeing the page is enough) and `Umb.Document.PropertyValue.Read` (a field is
  always shown). Migration 075 rewrote what groups held, and a group file
  naming one is read as its replacement (`PRUNED_PERMISSIONS`). The fork moves
  Umbraco's own checks to match.
- **Property values.** Saving a document (`PUT`, `PATCH`, update and publish)
  refuses, with a `403` naming the property, a change to a property the
  caller's groups may not write: `Umb.Document.PropertyValue.Write` from the
  group's setting for that property type, or its defaults where it has none,
  unioned over groups. A value sent back unchanged is not a change; one left
  out that was stored is. Values inside blocks are not checked.
- **Redirect management** needs Content, except turning URL tracking on or off
  for the whole site, which needs Settings.
- **Approval requests** (outside the contract, `docs/workflows.md`): asking to
  publish or unpublish a page needs Read and Update on it, and its request
  history Read, inside the caller's start nodes; otherwise `403`.

The verbs are Umbraco's, as its `DatabaseDataCreator` seeds them per built-in
group, except where a verb is prefixed `Crombolo.` (`packages/core/src/permissions.ts`).
Operations whose authorization differs from Umbraco's are listed in
`AUTHORIZATION_DIVERGENCES` (`packages/api-management/src/divergences.ts`).

A refusal is a bare `403`, as ASP.NET's authorization answers. Trees are not
refused but filtered: a restricted user's root shows only the way to their
start nodes, those nodes' ancestors marked `noAccess`. Users and user groups
carry rules about people — only admins see or touch admins, a non-admin hands
out only groups they are in and start nodes they reach, a non-admin sees and
edits only their own groups — which the users port enforces, answering with
Umbraco's statuses (`401` for the editor rules, `403` for the resource ones).

### Your profile

*Your profile* is a page at `<backoffice>/section/profile` (story 870), and Umbraco's panel at
the side is not used. The client is unchanged; the plugin does it:

- **The section,** `Crombolo.Section.Profile` (`plugin/profile.js`), has the side `none`, so the
  header draws no tab for it. The server gives it to everyone signed in (`shownSections`), and no
  group is granted it. Someone whose groups open nothing else lands there.
- **The page** draws our first card (picture, name, e-mail, language), then every
  `userProfileApp` in order of weight. *Appearance* and *Signing in* stand in for the client's
  theme and actions boxes with `overwrites`; its history box is the client's own.
- **An extension's** `userProfileApp` is on the page among ours, and its `currentUserAction` in the
  first card, both registered as they were for the panel.
- **The picture at the top right** (`Crombolo.HeaderApp.Profile`, `plugin/profile-menu.js`) opens
  the menu: *Your profile*, *View as* for an administrator, and *Sign out*.
- **The handle** (story 869) is checked as it is typed, by `handle-field.js`, and *Save* waits until it is right.
- **The handle and the language wait for Save,** and leaving before then asks first. The picture, the theme and
  whether comments are e-mailed take effect as they are chosen.
- **Name and e-mail** are read there, and changed in Settings, Users.

### People's pictures

One element, `crombolo-person` (`plugin/person.js`, story 868), draws a person wherever a list, card or
comment names one: their picture, or initials on one of six soft colours picked by the name
(`person-model.js`), with the name in words beside it. The icon is hidden from a screen reader.
`personOf`, `personWhen` and `personIcon` draw it, 24 pixels in a list and 32 in comments, history
and activity; what is put inside follows the name. Someone with no key, or no account here, has initials.
The client's own Users screens keep its avatar.

- **Asked for together.** `people-pictures.js` gathers everyone named in the same moment into one
  `GET crombolo/api/people-pictures?ids=` (a hundred at most), which gives each a 96-pixel picture
  as a `data:` address, and keeps them until they change.
- **Seen at once.** A change is broadcast as `Crombolo:People` `PictureChanged` with the person's
  key, from whichever server made it. The menu at the top right, which is always there, listens.
- **Choosing one** (`picture-dialog.js`, `picture-fit.js`) is done in the browser: dragged, or moved with the arrow
  keys, and zoomed with its slider or `+` and `-`. Only the square is sent, by the client's own upload.
- **The file** under `/media/people/` is read only with a back-office session or token, crops
  and all, `private, no-cache`; to anyone else it is a 404 that no cache keeps. It is served by this
  site whatever `media.publicUrl` says, and the remote protocol's media routes don't name it.
- **`GET crombolo/api/my-picture`** says which picture is the reader's and whether a sign-in
  service has one; `POST …/my-picture/service` goes back to that.

### People's handles

What a person is mentioned by (story 869, [`comments.md`](comments.md)) is read, checked and changed at `crombolo/api/handle`,
for the reader, or with `?user=` for someone else: `GET` gives `{ handle, mayChange }`, `GET …/check?handle=` a `{ problem }` in
words or null, and `PUT { handle }` keeps it. An administrator may change anyone's, also where the site's users are managed
elsewhere, and nobody else may. On the Users screens it is a box of its own (`user-handle.js`). The
screen's *Save* saves it, and leaving with one unsaved asks first (`user-handle-draft.js`); such a site has no *Save* there, so the box has one. For it, `user-details.js` stands in for the client's
*Details* view, with the client's own boxes.

### Viewing as a group

An administrator can turn their own back-office session, for up to an hour, to
exactly what one or more user groups may do (story 314): *View as* in the menu
their picture opens (`plugin/profile-menu.js`, `plugin/view-as.js`), a panel to tick the groups, and a banner
across the top while it is on, with Switch back. It is for checking a group's
set-up without making a test user.

- **Kept on the session.** `user_login_session` holds the groups' keys and when
  the view ends (migration 077), so it holds on every node and through a
  restart, and ends with the session or after the hour, whichever is first.
- **The whole session, and only it.** `AuthService` builds the
  identity from the session's groups instead of the user's
  (`AuthStore.loadGroupAuthorization`), and the start nodes, languages and group
  verbs come from the same groups (`loadAccess`). So every request in that
  session, the back office's own Management API calls included, has the
  groups' rights, and the administrators group's only when it is one of those
  chosen. Another session of the same person, a device sign-in or an API user's
  token is unaffected. An automatic self-approval counts the viewed groups too.
- **Administrators only, judged by who they really are.** The view applies only
  while the user is still an administrator in their own right; taken out of the
  group, their session goes back to their own rights. Starting one asks the
  same, whatever the session is viewing as now.
- **The endpoint,** `<backoffice>/crombolo/api/view-as`: `GET` says whether this
  session is viewing, as which groups and until when, and, to an administrator,
  lists the groups; `POST {groups: [keys]}` starts it (or replaces it), `403` for
  anyone else and `400` without a group that exists; `DELETE` switches back, for
  that session whatever it is viewing as, so a view without Settings or Users can
  always end. Each is audited, and everything changed while viewing says so
  ([`audit-log.md`](audit-log.md)).

## Real-time channels

- `/umbraco/serverEventHub` — SignalR hub emitting `notify` with
  `{ eventSource, eventType, key }`; drives live tree/store invalidation.
  It is not optional: while connected, the client serves entity details from a
  cache that only these events clear, so a save that announces nothing leaves
  the editor redrawing the old copy. The router announces every successful
  `Post`/`Put`/`Delete` on an entity (`serverEventFor` in `@crombolo/api-management`):
  `Created` with the generated key, `Deleted`, `Trashed` for a move to the
  recycle bin, otherwise `Updated`. Validation and folder operations announce
  nothing. As in Umbraco, the event reaches every connected user, including the
  one who made the change, before the response is sent.
- `/umbraco/PreviewHub` — emits `refreshed` with a document's key when it is
  saved, so an open preview reloads; signed-in only, like the event hub. Both
  share one Bun WebSocket handler, routed by the hub each socket joined
  (`combineHubs`).

Both honour `server/configuration.signalR.skipNegotiation`. Setting it `true`
lets us serve a **raw WebSocket** speaking the SignalR JSON hub protocol and skip
implementing the `/negotiate` handshake — that is the intended shortcut.

## Cross-cutting HTTP contract

- RFC 7807 `ProblemDetails` for every error (`isProblemDetailsLike` validates it)
- `401` triggers the client's re-auth queue, which then replays GETs
- Optional `umb-notifications` response header: a JSON array of
  `{ type, headline, message }`, surfaced as toasts and stripped by the interceptor
- Same-origin, or CORS with `Access-Control-Allow-Credentials: true`
- A write signed in by the session cookie (anything but `GET`, `HEAD` and
  `OPTIONS`) must come from this site. That covers the Management API, the
  routes that share its sign-in and the sign-in endpoints themselves. Otherwise
  the API answers it as signed out (`401`) and the sign-in endpoints refuse it
  (`403`). `Sec-Fetch-Site` decides when the browser sends it. Otherwise
  `Origin` must match the request's host, or `applicationUrl`, so a proxy that
  ends TLS doesn't trip it. `SameSite=Lax` alone would still let a sibling
  subdomain's page post a `text/plain` body with the cookie. A request carrying
  neither header isn't from a browser, so it passes, and so does one with a real
  bearer token. This is `isSameOrigin` in `@crombolo/auth`.

## Localisation

UI strings are **client-side** — `localization` extension manifests pointing at
`assets/lang/*.js` (28 locales), served from the vendored client. The server
contributes only the `lang` attribute on `<umb-app>`,
`user/current.languageIsoCode` (which a user changes with
`PutUserCurrentProfile`), `GET …/culture`, and any extra `localization`
manifests from packages. `…/dictionary` is *content* dictionary items (story `025`)
and unrelated.

## Free executable spec

`Umbraco.Web.UI.Client/mocks/` is an MSW mock server covering ~45 endpoint groups,
with `mocks/db` and `mocks/data` fixtures. It is the best available reference for
exact response shapes and a ready source of seed data — consult it whenever the
OpenAPI schema is ambiguous.

## Bare dependencies are bundled together

Packages that import a third-party dependency by bare specifier (the npm
build leaves those; Umbraco's Vite build inlines them) are bundled by
`scripts/vendor-backoffice.ts` into `deps/`, **in one build with code
splitting**: an entry per specifier, shared modules once under
`deps/chunks/`. Built one at a time, each Tiptap extension inlined its own
`@tiptap/core` and ProseMirror, and ProseMirror refuses to mix copies — the
rich text editor crashed on load. `tests/vendor.test.ts` checks there is one
copy.


## Content security policy

Story 313. Every back-office page, the sign-in page and the approval pages
included, sends a content security policy (`backOfficePolicy`,
`backoffice-host/src/content-security.ts`). An extension's screens run as the
signed-in user, and the browser cannot tell one screen from another, so the
policy is what stops a screen sending what it sees anywhere it did not declare.

| Directive | What it allows |
|---|---|
| `default-src` | the site |
| `script-src` | the site, and the page's own inline scripts by their nonce: the early theme script and the import map. A nonce is made for each page |
| `style-src` | the site, and inline styles: the client's components set `style` attributes |
| `connect-src` | the site, each origin an extension that is on declares in `http.outbound`, which its grant names (story 308), and the host's origin when `host` is configured (story 318) |
| `img-src`, `media-src` | the site, `data:` and `blob:`, the media store's public address, and, for images, the embedded video players' thumbnails and the shop's `imageOrigins` |
| `font-src` | the site and `data:` |
| `worker-src` | the site and `blob:`: the code editor's workers |
| `frame-src` | the site, the embedded video players, the site's public address, for the member preview, and its apps' (`deliveryApi.preview`), for theirs (story 827) |
| `frame-ancestors` | the site: no one frames the back office |
| `object-src` | nothing |
| `base-uri` | the site |
| `report-uri` | `<backoffice>/crombolo/api/csp-report` |

- **It follows the grants:** it is built for each page, so granting or removing an
  extension changes it at the next page load.
- **No `form-action`:** Chrome applies it to a form's redirects too, which would
  stop a sign-in handing off to an external provider.
- **What the browser blocks** is reported to `csp-report`, which takes it without
  signing in, at most 10 KB and 30 a minute from one address, and writes the
  directive and the blocked origin to the site's log, never a page's query string.
- **The site's own pages** are not covered: they are the site's to protect.
