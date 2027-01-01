# 1349 — Edit in new workspace is one click, and a workspace is renamed from the bar

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1119

## Story

As an editor, I want to start editing a live page with one click, and to name the workspace later if I care to, so that Main being read only doesn't make me choose a workspace first.

## Context

*Edit in workspace* (`1114`) opens a menu, with *New workspace* in it. The new workspace asks for no name: it takes the page's. It can be renamed already, by typing over the title of its own page, but nothing says so.

The maintainer, 2027-01-01: "If we can make it straightforward to rename workspaces then Edit In New Workspace could create the workspace with a default name which the user can change later". Of three ways they chose the one below, for 0.118.0, as every editor meets the button on the day that Main becomes read only.

Design board, drawn 2027-01-01 and **not approved yet**: <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>, artboards 59 to 63. Nothing is built until it is.

## Plan

1. **The button** is *Edit in new workspace*. It makes a workspace named after the item, with a number where the name is taken, and opens the item in it.
2. **The arrow beside it** lists the workspaces the person may work in, as the menu does now. It isn't there when there are none.
3. **Where one of those already changes the item,** the button is *Edit in “Spring campaign”* and goes there, so that nobody starts a second copy by accident. *New workspace* is then last under the arrow. Where several do, it is the one changed last.
4. **Everywhere that *Edit in workspace* is today:** pages, media, the Library, types, code and the settings that a workspace holds. What is asked from a tree, such as *Delete*, still asks which workspace, in its dialog.
5. **Rename** is beside the workspace's name in the bar, for its owner. It is done in place: Enter or *Rename* renames it, Escape or *Cancel* leaves it. A name that is taken is refused there, in the words the server has. Somebody who isn't the owner has no such button.
6. The workspace's own page keeps its title to type over.

**Commands:** none new. `crombolo workspace open` and `crombolo workspace rename` do both.

## Acceptance criteria

- [ ] With no workspace, one click on *Edit in new workspace* opens the same item in a workspace named after it, ready to edit, and there is no arrow.
- [ ] With workspaces that don't change the item, the click is the same, and the arrow lists them.
- [ ] With one that changes it, the button names it and goes there, and *New workspace* is under the arrow. A scheduled, sent or approved workspace is never offered.
- [ ] A new workspace nobody changed anything in is easy to leave: *Delete this workspace* is beside its name, as now.
- [ ] Each kind in the plan has the button, held by a table of cases of a pure function.
- [ ] The owner renames the workspace from the bar, and the bar, the list and the page show the new name. A name that is taken or empty is refused in place. Somebody else has no *Rename*.
- [ ] Both are done with the keyboard alone, and the field and its refusal are read out. A long name is cut short in the button, and its whole name is there to read.
- [ ] Somebody who may make no workspace sees what they see today.
- [ ] A browser test of each of the three states of the button, and of renaming. `edit-in-workspace.browser.ts` and the other specs that choose *New workspace* go the new way.
- [ ] No operation is added, so nothing joins the pairs and sequences of `938`.
- [ ] `docs/workspaces.md`, the release notes' opening and the walkthroughs (`1125`) say the new steps.
