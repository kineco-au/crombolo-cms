# 1161 — Undoing an edit leaves down a page deleted and restored since

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1150

## Story

As an editor, I want undoing an earlier edit to leave a page down when it has come down since, so that nothing goes live that nobody published.

## Context

Found 2026-12-31 while building `1150`, by the pair *restore, then undo what is below it* (`tests/support/operation-pairs-waiting.ts`). It was hidden until then, as the pair changed the page while it was in the recycle bin. The undo is the same in 0.117.0.

1. *Item* holds *Below*, both live. *Below* is changed and published.
2. *Item* is put in the recycle bin and restored: it and *Below* come back down.
3. The change of step 1 is undone. *Below* is live again, inside *Item*, which is down.

## Plan

**What is so today,** read in the code and not yet traced to the end: `undoneIn` in `packages/server/src/change-undo.ts` takes what was live before the change (`before`, from `servedBefore`) as what the undo puts back, whatever has happened to the page since. `now` says what is live today and is empty here.

1. Where the change found the page live and left it live, whether it is live is not the change's to put back: the undo restores the fields and leaves the page as it is, down in each language it is down in.
2. Where the change itself published the page or took it down, the undo puts that back as today.
3. Each language by itself, and media and Library items by the same rule. `1088` reads the rule from here.

**Tests,** failing first: the three steps above, in Main and through a workspace, for one language of two, on both databases; then the pair comes off the waiting list.

## Acceptance criteria

- [ ] Undoing an edit of a page that has come down since leaves it down, in each language, and puts its fields back.
- [ ] Undoing a change that published a page takes it down, and undoing one that took it down makes it live, as before.
- [ ] The pair is off the waiting list of `938`, and is kept.
- [ ] No new command: `crombolo changes undo` does it, and a test tries it there.
- [ ] Release notes.
