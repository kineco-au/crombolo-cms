# 459 — An extension owns a root of the site, and runs on every node

**Epic:** I — Hardening · **Priority:** should · **Size:** XL
**Depends on:** 311, 312, 321, 326, 328, 380

## Story

As someone who installs an extension on a site that takes its changes in workspaces and
serves visitors from several nodes, I want it to own one place in the site, its content
edited like any page and its visitors' data kept apart, and to answer wherever the site
answers, so that an extension works the same on every site and nothing it does skips the
way the site's changes are made.

## Context

An extension does a lot today, and three things go wrong together:

- **Its writes are refused where workspaces are required (380).** It calls the site through
  `api` (308), which builds each request itself and names no workspace, so on a site that
  takes changes only in a workspace every write it makes is refused: "This site takes changes
  in a workspace". The back office sends its workspace only on its own Management API calls,
  not on calls to an extension's routes or screens.
- **It runs only on nodes that serve the back office.** A node that only serves the site
  (role `web`) loads no extension, so its components render nothing and its public routes
  answer 404 there; only a single combined node shows them.
- **Its headless work has no one behind it.** Jobs, schedules and content event handlers run
  as the extension itself, with no person and no workspace, which a site that takes every
  change in a workspace has nowhere to put.

`454` planned a copy of each extension per workspace, with its tables copied and merged row
by row. That is large, and leaves writes that name no workspace refused. This story takes a
simpler line and replaces it.

The content an extension ships (its `schema/`, `nodes/`, `values/`, media and dictionary) is
applied at install and becomes the site's own (`bundles.md`); `328`'s remove can revert the
install's content run, and keeps it by default. Nothing records which types belong to
which extension.

## Decisions (2026-11-29)

1. **One per site, beside it.** An extension runs once per site, isolated as today (311),
   never copied per workspace. `454` is abandoned for this.
2. **Its writes are the person's, in their workspace.** The back office sends its current
   workspace to the extension's routes and screens, as it does to its own API calls. A call
   through `api` made while answering one carries that request's workspace, held to the
   rules the back office's own calls meet: one the person may use, `mine` opening their own,
   a merged one refused.
3. **No headless work.** Jobs, schedules and content event handlers (`jobs`,
   `events.content`) go. An extension declaring one is refused at `extension check`,
   discovery and install, by name, as `backoffice.code` is (431). What one did belongs in the
   site's own code, or is a person's action on a screen.
4. **A root path of its own.** The manifest declares a path (`/shop`) and the content type of
   its root page. Install refuses a path that a page, a site route or another extension
   already answers, saying which, and otherwise makes the root page there. People edit it and
   everything under it, but its URL stays the declared path, and it cannot be deleted or
   moved while the extension is installed. The pages the package ships install under it.
5. **Its content is the site's content.** Everything under its root is edited in a
   workspace, merged and moved between sites as any page is. The extension's screens write
   it through `api` as the person (2).
6. **Public routes answer under its root path**, reads and writes from visitors alike. A
   `routes.public` path outside the root is refused at check and install. On a workspace's
   address they read that workspace's content (2).
7. **Its tables hold what visitors write:** live data, as members and form entries are,
   never in a workspace and never merged. Kept or dropped on remove as `328` says.
8. **Every node runs it.** A `web` node loads the site's extensions too, for their
   components, public routes and table writes; their writes to the site's content are
   refused there by the write gate, as the node's own are. Screens and back-office routes stay
   with the nodes that serve the back office. With several nodes, its tables need Postgres.
9. **Its types are the site's to edit, with a warning.** Each content, media and data type the
   extension ships is recorded as its own. Editing one shows that the extension owns it and
   that its changes are lost on upgrade. An upgrade replaces them with the new version's, and
   its install panel and `crombolo extension upgrade` name, before it runs, each such type
   changed since install and each field the site added whose values go with it.
10. **Removing it puts its root in the recycle bin.** After a warning naming the root and how
    many pages are under it, the root and everything under it go to the recycle bin, in place
    of `328`'s "content is kept by default" for the root. Its types stay until the bin no
    longer holds any of its content, so a restore still works; then they are removed.
11. **What stays:** screens and sections, back-office routes, `api` acting for the person
    (325), media, requests out to the origins it was granted (301), its components rendered in
    its own process with no script (312, 330), and what each extension did (327). Deciding per
    request on paths it does not own is still `331`'s.

## Decided in planning (2026-11-29)

12. **One story,** built and released together rather than split.
13. **A root only when it needs one.** An extension that declares public routes or ships
    pages must declare a root path and root type; check, discovery and install say so by
    name. One with only screens, sections, back-office routes or components declares none,
    and takes no path in the site. "Root" here is its **root page** at its **root path**, not
    its install folder (`326`'s root).
14. **The root page goes under the page at its parent path:** `/shop` as a child of the page
    answering `/`, `/docs/api` as a child of the page at `/docs`. Install refuses, naming the
    path, when no page answers the parent. It takes the parent's domains and languages; its
    URL segment is locked.
15. **An extension installed before this** that declares public routes or ships pages but no
    root is left off at start, with the reason in Installed and `crombolo extension list`,
    until a version declaring a root is installed, as headless work is (3). The release notes
    say this is breaking: such an extension's public pages stop when the CMS is upgraded.
16. **A visitor write on a workspace's address is refused** (409): a preview reads the
    workspace's content (6) but never writes the extension's tables, so trying out a page in
    a workspace puts no test entries among real ones.
17. **What it ships is editable everywhere, with a warning.** The pages and the content, media
    and data types an extension ships are edited in a workspace or in Shared like the site's
    own, each showing one short line: "This content belongs to the extension ⟨name⟩. Any
    changes here are lost if the extension is reinstalled or upgraded." (for a type, "This
    type belongs to …"). An
    upgrade names, before it runs, each shipped page and type changed since install and each
    field the site added whose values go (9, extended to its pages).
18. **The same items on every site, by their keys.** The root page's key is derived from the
    extension's name (a UUID v5 of `extension-root:<name>`), and each page and type it ships
    keeps the key its package gives it, so every site that installs it holds the same items.
    On a locked site (`CROMBOLO_CONTENT=locked`, `388`) install, upgrade and remove still make
    their content changes there, as the one exception to `388`: the extension's own items,
    nothing else. A change bringing the same items from where the content is made (the same
    install, upgrade or remove there) finds them already as it leaves them and takes them as
    held, not as a conflict or a second root; one carrying edits to them applies as any edit
    does.

## Acceptance criteria

- [x] **Writes in the workspace:** a write through `api` from an extension's route or screen,
      called from the back office in a workspace, lands in that workspace; with `mine`, in the
      person's own; in a workspace they may not use, refused as the back office's would be.
      On a site requiring workspaces, a back-office route's write is never refused for naming
      none.
- [x] **No headless work:** an extension declaring jobs, schedules or `events.content` is
      refused at check, discovery and install, by name; one installed before is left off at
      start with that reason in Installed.
- [x] **A root only when needed:** an extension with public routes or pages and no root is
      refused at check, discovery and install, by name; one with neither installs with none;
      one installed before with routes or pages but no root is left off at start, saying so.
- [x] **Its root:** a declared path and root type install a root page under the page at the
      parent path (refused, naming it, where none answers); a path already
      answered is refused naming who answers it; the root's URL cannot be changed, and it
      cannot be deleted or moved while installed; the package's pages land under it.
- [x] **Public routes** outside the root are refused; under it they answer reads and visitor
      writes, and on a workspace's address read that workspace's content and refuse writes
      (409).
- [x] **Every node:** on a site with separate back-office and `web` nodes, a `web` node
      renders the extension's components and answers its public routes and table writes, and
      refuses its writes to the site's content.
- [x] **What it ships:** editing one of its pages or types, in a workspace or in Shared, shows
      the warning; an upgrade names the changed pages and types and the fields whose values go
      before it runs, then replaces them.
- [x] **The same keys everywhere:** two sites installing the extension hold its root page and
      shipped pages and types under the same keys; on a locked site install, upgrade and
      remove make their content changes there; a change carrying the same install, upgrade
      or remove from another site is taken as held, and one carrying edits to them applies.
- [x] **Remove:** the warning names the root and its pages; they go to the recycle bin; its
      types stay while the bin holds any of its content, and go once it holds none.
- [x] **Tests** for each, on both dialects; a browser journey: install an extension with a
      root, edit a page under it in a workspace and merge it, call a public route that writes,
      see the write on a `web` node, remove it and restore the root from the bin.
- [x] **Docs:** `extensions.md`, `bundles.md` (the payload's pages under the root, the
      removed permissions), `workspaces.md`, the extension SDK's reference, the threat model
      and the release notes.

## Plan

1. **Writes in the workspace (2):** the back office sends its workspace (`crombolo-workspace`)
   on calls to an extension's routes and screens (`packages/backoffice-host/plugin/`, the
   screens' host `packages/server/src/extension-screens.ts`); the extension process carries
   the request's workspace into each `api` call it makes while answering
   (`packages/server/src/extension-process.ts`, `packages/extension/src/channel.ts`), checked
   as the Management API checks its own (`mine`, may use, merged refused).
2. **No headless work (3, 15):** drop jobs, schedules and `events.content` from the runner
   (`packages/extension/src/runner.ts`, `types.ts`) and the host; refuse them at check,
   discovery (`extension-discovery.ts`) and install (`extension-install.ts`), by name; an
   installed one is left off at start with the reason, as is one with routes or pages and no
   root.
3. **The manifest's root (4, 13, 14):** `root: { path, type }` in the manifest types and its
   check; install makes the root page under the parent path's page, locks its segment, and
   refuses an answered path (a page, a site route, another extension) naming it; the root
   can be neither deleted nor moved while installed (the document routes' guards); the
   package's pages install under it.
4. **Public routes under the root (6, 16):** `routes.public` outside the root refused at
   check and install (`bundles.ts`, `bundle-grants.ts`); on a workspace's address reads see
   the workspace and writes answer 409.
5. **Every node (8):** start extensions on `web` nodes too (`server.ts`, `servesBackOffice`
   gates; `startExtensions`), with components, public routes and table writes, and the write
   gate refusing their content writes; screens and back-office routes stay on back-office
   nodes. Several nodes need Postgres for its tables: said at install.
6. **What it ships (9, 17):** record each page and type an install ships against the
   extension; the warning on editing one (back office, and the Management API's answer for
   tools); upgrade (`crombolo extension upgrade`, the install panel) lists changed pages and
   types and the fields whose values go, before it runs, then replaces them.
7. **The same keys (18):** derive the root page's key at install; keep the package's keys for
   shipped pages and types (refuse an install whose shipped keys another item already holds
   for something else); let install, upgrade and remove write the extension's own items past
   the locked-content gate; in staging, an item a change makes or replaces that the site
   already holds exactly as the change leaves it is held, not a conflict.
8. **Remove (10):** after a warning naming the root and its page count, the root and its
   pages go to the recycle bin; its types stay while the bin holds any of its content, and
   go once it holds none (on emptying the bin, or a later sweep).
9. **Tests,** both dialects, per criterion (`tests/extension-*.test.ts`; the `web`-node case
   beside `tests/integration/server-roles.integration.ts`); the browser journey in
   `tests/browser/`.
10. **Docs:** `extensions.md`, `bundles.md`, `workspaces.md`, the SDK reference, the threat
   model, the release notes (the breaking changes named: headless work, and routes or pages
   with no root, both left off).


## Implementation

- **The manifest** (`packages/backoffice-host/src/bundle-package.ts`): `crombolo.root: { path, type }`
  (`ExtensionRoot`, `ROOT_PATH`, `rootShapeProblems`, held in `validateBundlePackage`), with
  `rootParentPath`, `rootSegment`, `underRoot` and `shipsPages`. `extensionShapeProblems`
  refuses `events.content` and public routes or shipped pages with no root; it is not part of
  what makes a package a bundle, so one installed before is still found and left off at start
  (`startExtension`'s refusals), the reason in Installed and `extension list`
  (`bundle-admin.ts installed()`, on any node).
- **No headless work:** the runner no longer dispatches events or jobs, and `isolatedBundle`
  wires none; the description still names them so `isolationProblems` refuses them by name
  ("it declares jobs (sweep), schedules, content event handlers (…)"), and a site route
  outside the root, or with none. Before anything runs, `extension-shape.ts` reads the server
  half's source as story 440's event-name check does (jobs, schedules, `events: {`, and each
  `route('/…')` path written in it), at `extension check`, a file install (`declaresIn`) and
  what lands in a root (`landedProblem`); a registry version is held to the manifest's part
  (`declaresAt`). A bundle the site's config imports is the site's own code and keeps them.
- **Writes in the workspace:** the back office sends `Crombolo-Workspace` on calls to
  `/crombolo/api/bundle/…` (`inWorkspace`) and on a screen's call (`extension-screen.js`).
  `BundleCaller`'s back-office kind carries the request's `workspace` (`backOfficeCaller`),
  and `createBundleApi`'s `workspace` sends it on each `api` call, where the Management API's
  own scope holds it to the person (`mine`, may use, merged refused); with none on a site
  requiring workspaces it sends `mine`. `workspace-header.ts` holds the header's name.
- **Public routes on a workspace's address:** `workspace-site-scope.ts` makes the workspace
  site's scope module-wide (`servingWorkspace`). A visitor's write to a bundle's site route
  there answers 409 ("This is a workspace's preview"); `api` calls made answering one carry
  the workspace with the host's vouch (`vouchedWorkspaceOf`), which the scope lets read it.
- **Every node:** every node opens every owner's tables (`core.ts`; only an owner migrates
  them, a live start on `web` opens without provisioning). On a node that serves no back
  office, an in-process `api` read is answered by the back-office handler; a write answers
  409, "This node serves the site only" (`server.ts`). `data.tables` says at install that
  several nodes need Postgres (`DATA_TABLES_DETAIL`).
- **The root and what it ships** (`packages/server/src/extension-root.ts`, migration 111
  `AddExtensionItems`, `extension_item` / `ExtensionItemRepository`): placed in the content
  run after the schema sync (`placeExtensionRoot`), or alone for an extension with no payload
  (`placeRootAlone`); refusals by `extensionInstallProblem` before the grant; pages under it by
  `CheckOptions.pagesUnder`; the segment lock as a `checkItem`; move, trash and delete guarded
  by `DocumentOperationsOptions.protectedPage` (409), for Shared and workspaces. The owner line
  is `extension-owner-line.js` (a `workspaceFooterApp` on documents, document, media and data
  types) over `GET <backoffice>/crombolo/api/extensions/owner/{key}`; tools get
  `Crombolo-Owned-By` and `Crombolo-Owner-Warning`.
- **Upgrade:** `upgradeChanges` compares each shipped page with `content_applied`, each
  shipped type's schema file with the installed package's own, and lists the fields the site
  added; `GET …/extensions/installed/<name>/upgrade`, the remote protocol's
  `installed/<name>/upgrade`, the install panel's "What the upgrade replaces" and
  `crombolo extension upgrade`. The upgrade takes its own pages (`CheckOptions.takeBundle`) and
  schema files without `--replace-files`.
- **Remove** (`removeExtensionItems`): the root and its pages to the bin after the warning
  (`rootSummary`), its types marked removed and swept (`sweepExtensionTypes`) after a bin
  deletion or emptying and at start, once nothing is of them.
- **Staging** (`change-transfer.ts`): a file already as a change leaves it is held, before
  the missing-dependency check; pages were already held field by field.
- **Tests,** both dialects: `tests/extension-shape.test.ts`, `extension-workspace.test.ts`,
  `extension-web-node.test.ts`, `extension-root.test.ts`, `extension-same-keys.test.ts`;
  `extension-isolation`, `extension-live-start`, `extension-delegate`, `marketplace`,
  `change-transfer`, `workspace-backoffice` and `dashboard` extended or changed; the browser
  journey `tests/browser/extension-root.browser.ts`.
- **Docs:** `extensions.md` ("A root of its own, and every node"), `bundles.md` ("An
  extension's root", Permissions, Jobs, Undoing one), `workspaces.md`, `changes.md`, `api.md`
  (the SDK's row), the threat model (T20, T21), the release notes, the CLI reference.

### Changed from the plan

- **Plan 1 named the process and the channel:** nothing crosses the channel for it. Each
  capability is built per call in the CMS from the caller, and its lent functions run in the
  call's async context, so the workspace rides on the caller.
- **Headless work at check and install is found in the source**, as story 440's event names
  are: nothing runs before a grant, and a computed route path is caught at start instead.
- **A `web` node's write gate is for `api`:** a member's media or a redirect written there is
  as before. Its reads through `api` are answered in-process there, which they were not.
- **A remove is no change of its own:** each site removes the extension and both hold the
  same, so there is no change from where content is made to take as held; an install and an
  upgrade are, and are held.
- **The root page is published where it can be,** and left a draft under an unpublished
  parent or where its type has mandatory values, rather than refusing the install; a page
  above the root is guarded too, since moving it takes the root along.
- **"Changed since install" for a type** compares against the installed package's own files,
  still in its root, so it needs no digest column.
- **Restoring a page to where it was** skips its type's placement rules, as a restore with no
  target did: the back office's Restore names the original parent, and an extension's root is
  placed whatever its parent allows. Another target is still held to them.
- **The owner endpoint answers `null`** for an item no extension owns, not 404: the back
  office asks it for every item it opens.
- **The browser journey installs in the suite's setup,** as the command line does, since the
  Marketplace needs a registry the suite has not got; the journey checks the install in
  Installed and the tree, then edits in a workspace, merges, writes through a public route,
  reads it from a `web` node, removes and restores.

### Test runs (2026-11-29)

- Full suites: SQLite 5458 pass, 13 skip, 1 fail (`dashboard.test.ts`, the new owner line among
  the framework's manifests, fixed and passing since); Postgres 5460 pass, 14 skip, 0 fail.
- Integration: SQLite 107 pass; Postgres (`CROMBOLO_INTEGRATION_DB=postgres`) 105 pass, 2 skip.
- After the journey's two fixes, the files they touch again: SQLite 188 pass, Postgres 149
  pass.
- Browser: `extension-root.browser.ts`, 1 passed.
