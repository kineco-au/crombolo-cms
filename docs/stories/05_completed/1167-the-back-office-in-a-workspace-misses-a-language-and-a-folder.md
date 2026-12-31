# 1167 — In a workspace the history has its languages, and the trees their empty folders

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1115

## Story

As an editor, I want a page and the trees in a workspace to show what they show in Main, so that I'm not missing something without knowing it.

## Context

Found 2026-12-31 while the browser tests of `1114` were moved to workspaces. The first two were seen, the third was read in the code.

1. **The history of a page made in a workspace has no choice of language,** and lists every language's saves. `#nodeVaries` (`packages/data/src/repositories/documents.ts`) reads rows that such a page doesn't have yet.
2. **An empty folder made in Main's Components tree isn't in a workspace's tree.** Make a folder under *Data types* and choose *New data type…* in it: the new workspace's tree doesn't have the folder.
3. **A few fields that are read only in Main may take typing by keyboard,** such as *Amount* in a data type's *Details*. The client lays a cover over the field and doesn't mark it read only. Nothing can be saved there.

## Plan

1. Whether a page varies is read from its type where it has no rows of its own.
2. A workspace's tree has Main's folders, empty ones too, with those its own files make. A folder with nothing in it has no file, so it is Main's alone: say in `docs/workspaces.md` that making one is done in Main at once.
3. Try each kind of screen with the keyboard, in `main-read-only.browser.ts`. A field that takes typing is marked read only in the plugin, or in the fork where that can't reach it.

## Acceptance criteria

- [x] *History* of a page made in a workspace offers its languages and lists one at a time.
- [x] A workspace's trees have the folders Main has.
- [x] No field in Main takes typing with the keyboard where the screen is read only.
- [x] No new `crombolo` command and no operation added.
- [x] Release notes.

## Implementation

**What the tests showed first** (`tests/workspace-shows-as-main.test.ts`, all five failing): the type trees, forms,
actions, routes, middleware, components, stylesheets and scripts of a workspace had none of Main's empty folders, and a
page made in a workspace answered `varies: false`.

- **History.** `#nodeVaries` reads the page's type where it has no language rows. *Show* then offers its languages.
- **Folders.** The workspace's copy of its definitions is laid out with Main's empty folders (`layEmptyFolders`, for types
  and forms), the lists of actions, routes and middleware take them in (`withEmptyFolders`), and so does the port of its
  components, stylesheets and scripts (`createWorkspaceFilePort`). They are read from Main's folder each time and kept nowhere.
- **One inside a folder the workspace has renamed or emptied isn't shown,** or the old name would stay in the tree beside the new.
- **An empty folder is Main's alone,** so a folder of types or forms renamed or deleted in a workspace while empty is
  refused with 409, saying it is done in Main. It would be back at the next read otherwise.
- **The keyboard.** `covered-fields.js` stops keys, typing, paste, cut and drop in an editor the client only covers, in one
  place for every screen. It first looked for the cover inside `umb-property`, which `tests/plugin-boundary.test.ts` refuses, so it
  goes by what the client says on the editor itself: `readonly` where the field is, and a manifest without `supportsReadOnly`. The cover is
  laid by the same two. The field isn't
  made `inert`, which would hide its value from a screen reader. `main-read-only.browser.ts` focuses each such field on each
  screen and presses keys; `tests/covered-fields.test.ts` has the keys that pass. With the listener taken out the browser test fails
  on a data type's *Details*, where two number fields took an 8.

No migration, command, setting or operation, so nothing joins the pairs and sequences of `938`.

**A folder of forms made in a workspace** was answered as made and gone at the next read, as it has no file to hold. It is refused, 400, “An empty folder is made in Main.” The words types give, that a type moved into it makes one, would be untrue: no screen moves a form.
