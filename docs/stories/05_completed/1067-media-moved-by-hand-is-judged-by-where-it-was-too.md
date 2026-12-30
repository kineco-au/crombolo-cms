# 1067 — Media moved by hand is judged by where it was, too

**Epic:** D — Members and identity · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 908

## Story

As an administrator, I want someone limited to a folder to be given only what was theirs to open at the time, so that moving a file into their folder doesn't hand them what it was before.

## Context

Read in the code by the builder of `1041`, 2026-12-29, beside the fault of `908` it mended. Not tried.

*Pull* gives a person the pages, media and Library items edited since a time only where they may open each now and where it stood then (`908`). A media or Library item moved by hand from one folder to another in Main isn't recorded among the changes, so nothing says where it stood. It is judged by where it is now. One moved from a folder closed to them into theirs, and edited before or after, is then given.

That such a move isn't shown under *Changes* was settled in `1015` and stays so. The log's entry for the move can say what it was moved from, as it now says that something came out of the recycle bin.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Tried first, for media, Library items and Library folders.
- [x] One moved by hand since the time asked for is judged by where it stood then as well. Where nothing says, as for a move made before this release, only someone who may open the whole of its kind is given it.
- [x] What `leftOut` says of the move names no folder the person may not open.
- [x] No operation is added, so nothing joins the pairs and sequences of 938.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**It holds,** for media, Library items and Library folders, and for what is in a folder that was moved. `tests/moved-by-hand-access.test.ts` failed in 10 of 15 before the fix. The five that passed are a move by a publish, whose change says where the item was, and the log, which kept nothing to show.

**What the log keeps.** A `Move` entry ends in the key of what the item was in, or says the top level or the recycle bin (`withFrom` in `packages/data/src/repositories/binned-from.ts`). It is read inside the transaction that moves the item, and it is written whoever moves it: with a token, as a member, or by a publish.
Nobody is shown it, as the reader may not open the folder it names: `AuditLog` takes it off for the audit log, the command line and the remote protocol, and the page's history does too.

**How it is judged.** `itemsChangedSince` keeps it as `movedFrom` where the move is the first thing done to the item since the time. `closedSince` asks it before anything else, for the item and for each folder above it. It changes nothing in what is given: a move by hand is still named in `leftOut`, and is still not under *Changes* (`1015`).

**Where nothing says,** only someone who may open all of its kind is given it: a move logged before this release, and a time from before the oldest entry the log still has, for an item that was there then. The second wasn't in the story. Without it, a leak would come back as the log is cleared.

**`leftOut`** names the moved item and no folder, and the tests hold the refusal to that. **Operations of `938`:** none is new, and none does anything else than before.
