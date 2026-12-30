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

- [x] Undoing an edit of a page that has come down since leaves it down, in each language, and puts its fields back.
- [x] Undoing a change that published a page takes it down, and undoing one that took it down makes it live, as before.
- [x] The pair is off the waiting list of `938`, and is kept.
- [x] No new command: `crombolo revert` does it, and a test tries it there.
- [x] Release notes.

## Implementation

**Traced, 2026-12-31.** `tests/undo-leaves-down.test.ts` failed first, in Main and in a workspace: the page was live again with the text from before the edit, in both of its languages, with *Item* above it down. It did the same where the page's time had taken one language of two down, and for a Library item.
In Main it is `restoreServed` (`packages/transfer/src/revert.ts`), which publishes whatever `change_published_before` has where that isn't what is served now. In a workspace it is `pageBack` (`packages/server/src/change-undo.ts`), from the same rows. Both took what was live before the change for what the change had altered.

- **`leavingDown`** (`packages/data/src/repositories/down-since.ts`) reads a change's rows as an undo is to put them back: a language found live and left live, and down now, counts as down before. `readUndo`, `revertRun` and the check for what would be open to more people use it, so the preview, the rights asked and the undo agree.
- **What a change left live is in no row of its own.** It is what the first change after it found: `change_published_before`, or what a binning kept of what went to the bin with it (`934`).
- **With no change since,** a time to unpublish or the site's own code took it down, or the change did. An edit, a publish and an approval keep a place for each item they take down (`411`), so without one they took nothing down. An import and a revert don't, and their undo stays as it was.
- **Not touched:** what is in the bin as it is undone (`1084`), what the change itself put there, and changes from before migration 123. Media has nothing live of its own.
- **Nothing new is said.** An undo names what it leaves down only where the change had taken it down (`1084`), and here it hadn't.

**Tests.** `undo-leaves-down.test.ts` and `undo-leaves-down-cli.test.ts` (`crombolo revert`, in a site's folder and with `--profile`), on both databases. The pair is off the waiting list and passes; its steps are a kept sequence too, with the second site. No operation was added.
