# 1060 — An undo in Main after a later step leaves things as they were, or is refused

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 1017, 1053

## Story

As an editor, I want an undo to put back what it undoes or say why it can't, so that it never takes a live page down or puts an item somewhere else without a word.

## Context

Found by the sequences of `938` on the branch of `1053`, 2026-12-29. Each was replayed and happened again, on SQLite. None is traced to a line.

- **Pages:** `Main: bin Item`, `Main: move Below`, `Main: undo step 1`. Below and Deep are no longer served. For the Library the undo is refused.
- **Media:** `Main: bin Item`, `Main: restore Item`, `Main: bin Above`, `Main: undo step 2`. Item ends up in Above, in the recycle bin, not at the top. For pages and the Library it is refused.
- **Pages:** `one workspace: bin Deep`, `Main: bin Below`, `one workspace: go live`, `Main: undo step 2`. Deep stays in the bin, at the top. For media there is nothing to undo.
- **Pages and Library:** `Main: bin Above`, `Main: change Deep`, `Main: delete Deep`, `Main: undo step 1`. Deep serves nothing. This may be a rule of the test's that is wrong, as a later step deleted Deep.

Start at `undoInTheWay` in `packages/server/src/change-undo.ts` and at `packages/transfer/src/revert.ts`. The kinds answer differently, so for each it is settled first which is right.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] For each of the four, `docs/changes.md` says what the undo does, the same for pages, media and Library items, or why a kind differs.
- [x] An undo that can't put back what it is asked about is refused, naming what is in the way, and changes nothing. What went to the bin with it, and has been taken out by hand since, is left where it is, as `934` decided, and is now named before and after the undo.
- [x] The four are kept by name among the sequences and pass.
- [x] No operation is added, so nothing else joins the pairs and sequences of 938.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What each came to.** All four were faults, of three kinds (`tests/undo-after-a-later-step.test.ts` and six kept sequences, failing first):

| Found | Which was wrong | Now |
| --- | --- | --- |
| Pages: Item binned, Below moved out, the binning undone | the site, for saying nothing. Below isn't taken down by the undo: moved out of the bin by hand it is a draft (`919`), and `934` leaves it where it is | done, and `left` names what stays: *Left where it is, as it has been moved out of the recycle bin since* |
| Pages: Deep binned by a publish after Main binned Below, Main's undone | the same | done, and `left` names it: *Left in the recycle bin* |
| Media: Item restored, binned again with Above, the restore undone | the site: it answered *done* and did nothing | refused, naming Item, as for pages and the Library |
| Pages and Library: Above binned, Deep changed and deleted there, the binning undone | the site: Deep came back a draft, where `docs/changes.md` says live as it was, with the text it was given | live as it was, the newer text beside it as a draft |

**The fixes.** `outSince` and `stands` (`packages/server/src/change-undo.ts`), and `keepBelowInBin` (`packages/data/src/repositories/deleted-from-bin.ts`), which passed over what had been changed in the bin.

**Two more in the same place,** mended too: a Library item binned by itself, changed there and deleted came back without that text; and a page live with a newer draft, binned and deleted from the bin, came back at the top level, not in what it was in.

**Not as the criterion says: refused, or named.** Where a page was taken out since, the undo still goes on and names it. Refusing would take away the undo of everything else that was binned with it, and for media nothing could then be undone, as a move of media by hand is in no change. It is left as a choice.

**Operations of `938`:** none is new.

**Runs,** 2026-12-29: its own tests, the kept sequences and the undo, revert, replace and workspace files on SQLite and Postgres; the pairs all on SQLite, and those of a workspace, and of pages and the Library across, on Postgres. Five minutes of sequences on each found nothing of this story's.
