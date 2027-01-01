# 1324 — What is done in a workspace is undone and redone one step at a time

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L, to be split once planned · **Release:** 0.119.0
**Depends on:** 1087, 1325

## Story

As an editor, I want to undo the last thing I did in a workspace, and the one before it, and redo them, so that I can try something without fearing for my work.

## Context

Asked for by the maintainer, 2027-01-01: "undo should maintain a list of operations to undo same as eg vscode".

**In the code today,** by reading:

- *Undo change* in a workspace is not a step back. It puts one item back **as Main has it**, with every edit, move, order and deletion the workspace made to it. There is no redo.
- Nothing keeps the steps. A page's saves are kept as versions in the workspace, but for a move, an order or a deletion only the latest of each kind is kept, and a file holds only the text it has now.

So the list is new, and each operation has to say what it found before it.

**The words, as in an editor with git,** which the maintainer named as the model:

| What | Word |
|---|---|
| The last step in a workspace, taken back | *Undo*, and *Redo* |
| One item put back as Main has it | *Discard changes* (today *Undo change*) |
| A published change taken back | *Revert* (`1325`) |

## Plan

1. **A step** is one thing a person did: a save, a move, an order, a deletion, something made or copied, a file saved, an import into the workspace. It is kept with who did it, when, what it is called, and for each item it touched what the workspace had before and after.
2. **Undo** takes back the last step not yet undone. **Redo** does it again. A new step clears what could be redone.
3. **The list** is on the workspace's page, newest first, with *Undo to here*. What is undone stays in the list, greyed, until it is cleared.
4. **It is kept until the workspace is published or discarded.** After that there is *Revert*.
5. **A step is checked as the operation is:** who may make the change may take it back. While the workspace waits for approval nothing is undone, as nothing else is changed.
6. **What came from outside,** such as *Update from Main* or a linked workspace, is a step too, or the line the list doesn't go past: to be settled by what each holds.
7. Ctrl+Z inside a text field stays the browser's own, for typing not yet saved.

## To decide

1. **Whose steps, where several people share a workspace:** one list for the workspace, with who did each, which asks before it undoes somebody else's (recommended); or each person's own steps, refused where somebody has changed the same item since.
2. **How many steps are kept:** all until the publish (recommended, measured first), or a number.
3. **Whether the keyboard does it** outside a text field.

## Acceptance criteria

- [ ] The decisions are recorded here, and a design board of the buttons and the list is approved before they are built.
- [ ] Each operation a workspace takes is undone and redone alone, and leaves the workspace exactly as it was before it and after it: pages, media, Library items, blueprints, types, files and settings.
- [ ] Ten different steps undone one by one give the workspace as it was opened, and redone one by one give it as it was.
- [ ] A page edited and then deleted comes back by one *Undo* with its edits.
- [ ] A step that can't be taken back, because of what Main or somebody else has done since, is refused with why, and nothing is half undone.
- [ ] Main is never changed by either.
- [ ] `crombolo workspace undo <workspace>` takes back the last step, `redo` does it again, and `steps` lists them, here and on a hosted site. `crombolo workspace undo <workspace> <item>`, which puts an item back as Main has it, becomes `workspace discard-changes`; the old form goes on working and says so.
- [ ] Undo and redo join the pairs and sequences of `938`, on both databases.
- [ ] What the steps add to the database is measured on the large site of `945` and written here.
- [ ] An open workspace is unharmed by the upgrade: its list begins empty. Docs, guides and release notes, in words approved by the maintainer.
