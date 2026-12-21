# 713 — An action is made from the Components tree

**Epic:** U — The Components tab · **Priority:** must · **Size:** M · **Release:** —
**Depends on:** 645

## Story

As someone working on a site in the back office, I want to make a server action from the Actions row
of Components, and to open the row by clicking it, as I can with Forms, so that a site with no
actions yet is not stuck without any.

## Context

Reported by the maintainer, 2026-12-21, on the demo site, in Main: the Actions row has no "…" menu,
and clicking it does not select it.

- **No menu.** Story `645` left making, renaming and deleting a module off the row: its board drew
  none (`645`, "Decisions made while building"). `actions-tree.js` draws no `uui-action-bar`.
- **Not selected.** The row has no address of its own: a click only opens and closes it. With no
  modules it has nothing to open, so a click does nothing. The address without a module,
  `section/content/structure/actions`, answers "Not found.".
- The server already takes a new module, a rename and a delete under `actions/` through the
  components' file API, from someone with Code, in Main, while code is not locked.
- `crombolo components new actions/<name>` writes a component's scaffold there, not an action's.

## What is built

The Forms row (`definition-tree.js`) is the pattern, its menu, buttons and words reused.

- The row and each folder: "…" with **New action** (also the "+" button), **New folder…**, and on a
  folder **Rename…** and **Delete**. A module: **Rename…** and **Delete**. None of them in a
  workspace, where code is locked, or without the Code permission.
- A click on the row selects it and opens the list of modules, as Forms' does.
- A new module opens in the editor with a working action in it, and is made when saved.

## Acceptance criteria

- [x] In Main, with Code, the Actions row shows its menu and "+", with no modules as with some;
      a new action is named, saved, listed, counted and opened, at the top or in a folder.
- [x] Clicking the row selects it and opens its screen: the modules, or an empty list with the
      button that makes one.
- [x] A folder is made, renamed and deleted, and a module renamed and deleted, each delete asked
      with `ask()`. Deleting or renaming one that a template uses names what uses it first.
- [x] A name that cannot be an action module's, or is taken, is refused in words, and nothing is
      written. A module that does not compile is refused as a save of one is.
- [x] In a workspace, with code locked, or without Code, no menu shows, and the server refuses
      each of these too.
- [x] `crombolo components new actions/<name>` writes an action's scaffold, the same one. Rename and
      delete have no command, as for every other component: they are the file's own.
- [x] Unit tests of the tree's model, the choices each state offers, the scaffold and the server's
      refusals; a browser test that makes the first action on a site from the row, run in CI.
- [x] `docs/writing-components.md`, the CLI reference and the release notes.

The criteria left open wait for the browser suite in CI: they are the screens' own behaviour,
which no unit test draws.

## Implementation

- **The row** (`actions-tree.js`). It has an address, `structure/actions`, so a click selects it
  and opens the list; it is active for the list and a new action, a module's own row for a module.
  Its "…" and "+" are drawn as Forms' (`#menu`), from `actionChoices` in `actions-model.js`, which
  offers nothing unless the list says `editable`. The row itself needs Code, by its manifest.
- **The screens.** The route opens `actions-overview.js`: the list, or `action-module.js` where the
  address has `?module=<path>` or `?new=<folder>`. A new one is named and saved there; the file is
  written by that save.
- **Following a change.** The tree dispatches `crombolo:actions-changed`, with `{ from, to }` for a
  rename and `{ from }` for a delete, then moves the address (`addressAfter`): to the new name, or to
  the list. A module open with unsaved changes keeps them through a rename of it or its folder.
- **Modules** are made, renamed and deleted through the components' file API. `actionFilePort`
  (`adapters/action-file-port.ts`) holds `actions/` there to `isActionName`, the rule a generation
  loads by, and to one module of a name (`actionPathProblem`), and makes `actions/` with the first
  module. The file API's refusals of a name now carry the detail, where there is one.
- **Folders** go through `POST`, `PUT` and `DELETE <plugin>/api/actions/folders`, as Forms' do
  (`definition-folders.ts`), since the file API renames no folder. It needs Code, is refused in a
  workspace and while code is locked, asks the workflows naming types and code, and is audited as
  `PartialViewFolder`; a rename records each module as removed and added. The list names empty
  folders too.
- **The starter** is `actionScaffold` (`action-modules.ts`), answered by `GET actions?new` and
  written by `crombolo components new actions/<name>`, which refuses `--folder` and `--workspace`.
- **Imports are not rewritten** by a rename: a template using the module keeps the views before it
  serving until it is changed, so what uses it is named first.
- **Tests.** `tests/actions-backoffice.test.ts`; `tests/browser/actions.browser.ts`, two more; the
  accessibility sweep's Actions and New action screens.

Checked in a browser 2026-12-21 (`actions.browser.ts`, all passing): the row's menu and "+", the row
selected and its list opened, an action made, renamed and deleted. A folder made, renamed or deleted
is tested on the server and in the tree's model, not in a browser.
