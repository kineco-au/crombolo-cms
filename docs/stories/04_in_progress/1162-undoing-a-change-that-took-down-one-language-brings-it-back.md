# 1162 — Undoing a change that took down one language brings it back

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1161

## Story

As an editor, I want undoing a change to bring back a language it took down, so that the page is live again in all the languages it was live in.

## Context

Found 2026-12-31 while building `1161`, confirmed on SQLite. The undo is the same in 0.117.0.

1. A page is live in English and Danish.
2. In a workspace, Danish is unpublished, and the workspace is published.
3. That change is undone. Only English is live.

## Plan

**What is so today,** read in the code: `leftAsTheyWere` (`packages/transfer/src/revert.ts`) takes a page whose fields are as they were before the change as one with nothing to put back. It doesn't ask which languages were live.

1. A page is left as it was only where the languages live now are those the undo would leave live. `leavingDown` (`1161`) says which those are, so a language that has come down since for another reason stays down.
2. The preview, the rights asked and `crombolo revert` go by the same answer.
3. A time to unpublish that passed is a change of the page's time and not of this one: it stays as `1161` leaves it.

**Tests,** failing first, on both databases: the three steps in Main and in a workspace; the last language of two and the only one; a Library item; `crombolo revert`. The pairs of `938` have no unpublish of one language: add it, or say why not.

## Acceptance criteria

- [ ] Undoing a change that took down one language of several makes it live again, for a page and a Library item.
- [ ] The preview says the language goes live again, and publishing is asked of whoever undoes it.
- [ ] A language that came down since for another reason stays down.
- [ ] No new command: `crombolo revert` does it, and a test tries it there.
- [ ] Unpublishing one language is among the operations of `938`, or this doc says why not.
- [ ] Release notes.
