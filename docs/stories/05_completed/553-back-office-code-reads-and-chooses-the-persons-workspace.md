# 553 — Back-office code reads and chooses the person's workspace

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L
**Depends on:** 545

## Story

As someone writing a back-office section for a site, I want to know which workspace the
person is working in, hear when they change it, and put them into one, so that my section
can follow the work they are doing without reaching into the back office's own modules.

## Context

The back office keeps the person's workspace itself (`currentWorkspace` and
`chooseWorkspace` in `workspace-client.js`, kept in `sessionStorage`) and sends it as
`Crombolo-Workspace` on its own calls and on an extension's routes and screens
(docs/extensions.md). Nothing documented tells a section's own code which workspace is
chosen, or lets it choose one: a section that tracks pieces of work, each done in a
workspace of its own, can't mark the one the person is in or take them to another without
importing a module that may change in any release. `crombolo:workspaces-changed` says that
something changed, not what is chosen.

## Decided

- **A public module** for back-office code (a subpath of the umbrella package, as
  `@crombolo/crombolo/branding` is) exports `currentWorkspace()`, answering `{ key, name }`,
  `{ key: 'shared' }`, or nothing where no workspace applies (the live side, story 545), and
  `chooseWorkspace(key)`, which does what choosing it in the switch does, refusing one the
  person may not use as the switch would.
- **An event** on `window`, `crombolo:workspace-chosen`, with `{ key, name }` in its
  detail, each time the chosen workspace changes, by the switch or by `chooseWorkspace`.
- **The back office's own switch uses the same module,** so the two can't drift.

## Found in planning (2026-12-09)

- **Choosing reloads today:** the switch stores the choice and reloads the page
  (`workspace-switch.js`, `enter`), so nothing has changed under a running screen until now.
- **A site's back-office code is bundled** with what it imports, Umbraco's `@umbraco-cms/*`
  aside (`site-backoffice-build.ts`): an imported module is a copy in the site's bundle, so it
  works through what the tab stores and through events, never through the plugin's own state.

## Decided in planning (2026-12-09)

- **Choosing switches in place.** The switch, the strip and every later request move to the
  new workspace at once, with no page reload, by the switch or by `chooseWorkspace`, and
  `crombolo:workspace-chosen` fires on `window` with `{ key, name }`.
- **The open section is reopened** at the same address, so its tree and editor are built and
  read again in the new workspace. An editor with unsaved changes asks first, with Umbraco's
  own leave-without-saving prompt; staying cancels the switch, and no event fires. A section
  whose manifest says it follows the workspace itself (`meta.cromboloFollowsWorkspace`) is
  left open, keeping its own state, and follows the event.
- **The module is a package subpath,** `@crombolo/crombolo/workspace`, bundled into the
  site's code: `currentWorkspace()` reads what the tab stores, as the switch shows it (the
  person's own where the site requires a workspace and none is chosen; nothing on the live
  side); `chooseWorkspace(key)` hands the choice to the back office's switch by an event and
  answers a promise once it is done, or rejects in the switch's words. One place switches.
  How the tab stores its workspace and both events are a contract kept between releases.
- **Size L:** switching in place, the reopen and the prompt are new to the back office.

## Acceptance criteria

- [x] A section's script reads the chosen workspace, Shared, the person's own where one is
      required, and nothing on the live side.
- [x] Choosing in the switch moves the strip and later requests without a reload, reopens
      the open section in the new workspace, and fires `crombolo:workspace-chosen`.
- [x] An editor with unsaved changes asks before switching; staying leaves the workspace and
      the editor as they were, with no event.
- [x] A section marked `meta.cromboloFollowsWorkspace` is left open and gets the event.
- [x] `chooseWorkspace` from a section does what the switch does, resolves once switched,
      and rejects for a workspace the person may not use, in the switch's words.
- [x] docs/extensions.md and docs/backoffice-hosting.md describe the module, the event and
      the manifest flag; a browser test covers a section reading, choosing and following.

## Implementation (2026-12-09)

- **The contract** is `packages/backoffice-host/plugin/workspace-contract.js` (with a `.d.ts`),
  read by the plugin and exported as `@crombolo/backoffice-host/workspace` and
  `@crombolo/crombolo/workspace` (`packages/crombolo/src/workspace.ts`: `currentWorkspace`,
  `chooseWorkspace`, `WORKSPACE_CHOSEN`, `ChosenWorkspace`). It imports only `sides.js`. The tab
  keeps `crombolo.workspace` as before and, where a workspace is required, the person's own as
  `crombolo.workspace.own`, written as `workspaces.js` starts and at each switch.
- **One place switches,** `workspace-choosing.js`, made by `workspaces.js` once workspaces are
  on: the switch, the Workspaces list and page, and `crombolo:choose-workspace` all call it. It
  checks the choice as the switch offers it, asks an editor with unsaved changes, keeps the
  choice, tells `crombolo:workspaces-changed` and `crombolo:workspace-chosen`, and raises the
  fork's existing `crombolo:reopen-section`, which rebuilds the routes at the same address. No
  fork change.
- **Unsaved changes:** the plugin dispatches the router's `willchangestate` with an address
  away; an entity editor with unsaved changes cancels it and opens `Umb.Modal.DiscardChanges`,
  watched through `UMB_MODAL_MANAGER_CONTEXT`. Discard's own navigation is cancelled the same
  way, so the address stays. No prompt within three seconds of a cancel counts as Stay.
- **The flag:** `meta.cromboloFollowsWorkspace` on any section manifest; `followsWorkspace: true`
  on a site's section (`SiteSection`, `DeclaredSection`), checked at boot.
- **A closed workspace** (merged, rejected, deleted) the tab was in moves the tab out through
  the same switch, unasked; on the Workspaces page without reopening.
- **Tests:** `tests/workspace-choosing.test.ts`, `tests/site-backoffice.test.ts` (the flag, and
  the subpath bundled into a screen), `tests/api-surface.test.ts`;
  `tests/browser/workspace-code.browser.ts` with a Tasks section in `tests/browser/serve.ts`.
