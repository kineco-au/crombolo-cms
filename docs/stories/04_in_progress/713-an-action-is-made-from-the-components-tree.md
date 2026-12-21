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

- [ ] In Main, with Code, the Actions row shows its menu and "+", with no modules as with some;
      a new action is named, saved, listed, counted and opened, at the top or in a folder.
- [ ] Clicking the row selects it and opens its screen: the modules, or an empty list with the
      button that makes one.
- [ ] A folder is made, renamed and deleted, and a module renamed and deleted, each delete asked
      with `ask()`. Deleting or renaming one that a template uses names what uses it first.
- [ ] A name that cannot be an action module's, or is taken, is refused in words, and nothing is
      written. A module that does not compile is refused as a save of one is.
- [ ] In a workspace, with code locked, or without Code, no menu shows, and the server refuses
      each of these too.
- [ ] `crombolo components new actions/<name>` writes an action's scaffold, the same one. Rename and
      delete have no command, as for every other component: they are the file's own.
- [ ] Unit tests of the tree's model, the choices each state offers, the scaffold and the server's
      refusals; a browser test that makes the first action on a site from the row, run in CI.
- [ ] `docs/writing-components.md`, the CLI reference and the release notes.
