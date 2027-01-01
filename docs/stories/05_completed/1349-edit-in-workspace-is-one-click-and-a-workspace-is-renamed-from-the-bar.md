# 1349 — Edit in workspace is one click, and a workspace is renamed from the bar

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1119

## Story

As an editor, I want to start editing a live page with one click, and to name the workspace later if I care to, so that Main being read only doesn't make me choose a workspace first.

## Context

*Edit in workspace* (`1114`) opens a menu, with *New workspace* in it. The new workspace asks for no name: it takes the page's. It can be renamed already, by typing over the title of its own page, but nothing says so.

The maintainer, 2027-01-01: "If we can make it straightforward to rename workspaces then Edit In New Workspace could create the workspace with a default name which the user can change later". It is in 0.118.0, as every editor meets the button on the day that Main becomes read only.

Design board, approved by the maintainer 2027-01-01 (version `1798792646-5e70`): <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>, artboards 59 to 63.

## Plan

1. **The button** stays *Edit in workspace*. Pressed, it makes a workspace named after the item, with a number where the name is taken, and opens the item in it. It does so on every item, whatever workspaces change it already.
2. **The arrow beside it** opens a menu: *New workspace*, which does the same, then under the heading *Existing workspace* those the person may work in. Those that already change the item come first, each with *Edited* and who edited it, then the rest. With none there is no arrow.
3. **A second copy can be made by accident,** which the maintainer accepted for a button that always does the same. *In workspaces* on the page says who already edits it, and the second to be published resolves the conflicts.
4. **Everywhere that *Edit in workspace* is today:** pages, media, the Library, types, code and the settings that a workspace holds. What is asked from a tree, such as *Delete*, still asks which workspace, in its dialog.
5. **Rename** is beside the workspace's name in the bar, for its owner. It is done in place: Enter or *Rename* renames it, Escape or *Cancel* leaves it. A name that is taken is refused there, in the words the server has. Somebody who isn't the owner has no such button.
6. The workspace's own page keeps its title to type over.

**Commands:** none new. `crombolo workspace open` and `crombolo workspace rename` do both.

## Acceptance criteria

- [x] One click on *Edit in workspace* opens the same item in a new workspace named after it, ready to edit, also where other workspaces change the item. `tests/browser/edit-in-workspace.browser.ts`, "one click makes a workspace": the second time as *name 2*, beside one that changes the page.
- [x] The arrow has *New workspace*, then *Existing workspace* with those that change the item first and who edited it. With none there is no arrow. A scheduled, sent or approved workspace is never offered. The same test for the menu and for no arrow, `tests/edit-in-workspace-model.test.ts` for the order and whose, `tests/edit-in-workspace.test.ts` for one scheduled, `tests/covered-save.test.ts` for one waiting for approval.
- [x] Who edited it is said only as far as *In workspaces* on the page says it to the same person. `tests/edit-in-workspace.test.ts`, "whose each is": the owner and somebody it is shared with, beside what *In workspaces* is told.
- [x] Pressed twice quickly, one workspace is made. The browser test presses it twice and finds one. `oneAtATime` in `tests/edit-in-workspace-model.test.ts`.
- [x] A new workspace nobody changed anything in is easy to leave: *Delete this workspace* is beside its name, as now. The browser test finds it there, and not off, as soon as the workspace is made.
- [x] Each kind in the plan has the button, held by a table of cases of a pure function. `buttonOf` in `tests/edit-in-workspace-model.test.ts`, and the bars that hold it in `tests/main-read-only-model.test.ts`.
- [x] The owner renames the workspace from the bar, and the bar, the list and the page show the new name. A name that is taken or empty is refused in place. Somebody else has no *Rename*. The browser test, "its owner renames a workspace beside its name", on all four.
- [x] Both are done with the keyboard alone, and the field and its refusal are read out. A long name is cut short in the menu, and its whole name is there to read. Both browser tests use the keyboard, and the second reads the field's name, its refusal and `aria-invalid`. The whole name is what is read out of each item in the menu (`tests/edit-in-workspace-model.test.ts`) and its tooltip; that it is cut was not tried.
- [x] Somebody who may make no workspace sees what they see today. No button where there is none to work in: `buttonOf`'s table, and each bar's condition in `tests/main-read-only-model.test.ts`.
- [x] A browser test of the button, of its menu with and without workspaces that change the item, and of renaming. `edit-in-workspace.browser.ts` and the other specs that choose *New workspace* go the new way. The two new tests, and `editInNewWorkspace` in `tests/browser/fixtures.ts`, which the others use.
- [x] No operation is added, so nothing joins the pairs and sequences of `938`. `POST workspaces` and `PATCH workspaces/{key}` were there.
- [x] `docs/workspaces.md`, the release notes' opening and the walkthroughs (`1125`) say the new steps. The sixteen guides of the back office were followed by hand with the new button, 2027-01-01.
