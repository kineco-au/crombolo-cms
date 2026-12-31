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

- [ ] *History* of a page made in a workspace offers its languages and lists one at a time.
- [ ] A workspace's trees have the folders Main has.
- [ ] No field in Main takes typing with the keyboard where the screen is read only.
- [ ] No new `crombolo` command and no operation added.
- [ ] Release notes.
