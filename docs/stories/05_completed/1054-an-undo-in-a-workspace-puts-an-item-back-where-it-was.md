# 1054 — An undo in a workspace puts an item back where it was

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 1017, 1018, 1039

## Story

As an editor, I want what I undo in a workspace to go back where it was before, so that nothing ends up somewhere I never put it.

## Context

Found 2026-12-29 by the sequences of `938` on the branch of `1017`. The first is from its last run. The others were seen once, on earlier commits, and not tried again.

In fewest steps:

- **Media:** `one workspace: move Deep`, `one workspace: bin Target`, `one workspace: undo Deep`. Deep ends out of the bin, in Below.
- **Media:** `one workspace: move Item`, `one workspace: bin Target`, `one workspace: undo Item`. Item is out of the bin, in Above. Probably the same.
- **Media:** `one workspace: delete Below`, `one workspace: move Item`, `Main: bin Item`, `one workspace: undo Below`. Deep is out of the bin.
- **Pages:** `one workspace: move Deep`, `Main: bin Deep`, `Main: bin Target`, `one workspace: undo Deep`. Deep ends at the top.
- **Pages:** `one workspace: make Members`, `one workspace: delete Members`, `Main: bin Members`, `one workspace: undo Members`. What was made is there again.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Each is tried again on `main` first, and settled as a fault or as a rule of the test’s that was wrong, with why written here.
- [x] An undo in a workspace leaves each item where it was before what is undone, or is refused and names why, for pages, media and Library items.
- [x] Each is kept by name among the sequences.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**None of the five is a fault of the site.** Each was replayed by its steps:

| Steps | Now |
| --- | --- |
| Media: moved Deep, binned Target, undid Deep | right: Deep is back in Below, where Main has it and out of the bin. It was kept by name before; now for pages too |
| Media: moved Item, binned Target, undid Item | the same |
| Media: deleted Below, moved Item, Main binned Item, undid Below | **the test's rule was wrong** |
| Pages: moved Deep, Main binned Deep and Target, undid Deep | right: Deep is in Main's bin by itself, where Main has it |
| Pages: made in Members, deleted Members, Main binned Members, undid Members | **the test's rule was wrong** |

**The two rules,** both in `undoneThere` (`tests/support/operation-pairs.ts`):

- *Deleted out of what is moved out of Main's bin.* The rule had Below out of the bin and Deep, in it, still in the bin because Main has Deep there. Main has it there only because it went with Item, and the workspace took Item out. What is below an item is in the bin when the item is.
- *Made in what is deleted, which Main bins.* The rule took what the workspace had made for gone. Undoing a deletion brings that back, and since Main has the page in the bin, what was made is at the top with its place lost: the same as if the page had never been deleted (`1021`).

A third came from the five minutes of sequences run for this story: *put in order in what is deleted, and the deletion undone*. The rule had Main's order again; the order the workspace gave before the deletion is what was there, and it is.

`tests/operation-rules.test.ts` puts a fault in on purpose to show that the mended rule still finds one.

**Looked for further, and not found.** All 3,425 ways to do two things to a branch in a workspace and Main (move, bin, delete, make; three for a Library item, with restores), then undo one in the workspace, and 1,377 with a second workspace publishing between: no rule broken, for pages, media and Library items, on SQLite.
So nothing in `workspace-places.ts` was changed.

**Kept by name:** *a branch moved into what is binned with it, and its move undone*, *deleted out of what is moved out of Main's bin, and that undone*, *moved into what Main bins after it, and its move undone*, *made in what is deleted, which Main bins, and the deletion undone*. A workspace doesn't change Library folders, so
the Library has only the one that needs none.

**The copy of the test database on Postgres** (`tests/support/operation-site.ts`) is made whatever sessions earlier files left open: those in this run's own database are ended first. It refuses any database that isn't the run's own.

**Runs,** 2026-12-29: the kept sequences and `tests/operation-rules.test.ts` on SQLite and Postgres; the pairs all on SQLite, and those of a workspace, and of pages and the Library across, on Postgres. The undo, put-back, replace and staged-import files on Postgres, after other files in one process, which is where the copy of the database had failed. Five minutes of sequences found nothing on Postgres, and on SQLite the rule about order above, mended after that run.

Nothing changed for people running a site, so there is no release note.
