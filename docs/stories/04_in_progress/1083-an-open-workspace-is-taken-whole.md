# 1083 — An open workspace is taken whole

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1049

## Story

As somebody who sends a workspace to another site before publishing it, I want all of it to arrive, so that both sites end the same.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **A page made or copied in it** arrives as a draft though the publish makes it live (`793`). A note says so.
- **A Library folder made in it** isn't in the change, unsaid, and its items land at the top.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A page made in an open workspace is live on the other site once published there, as a new page of a workspace is here.
- [x] Library folders go with it, made, renamed, moved and binned.
- [x] Taken while open and taken once published, the same workspace arrives the same.
- [ ] Each sequence kept for these passes and is off the list, and stays as a test.
- [x] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [x] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## What the tests showed

`tests/change-same-live.test.ts` and the kept sequences, on SQLite, before the fix: a page, a Library item and a page in two languages made in the workspace arrived as drafts, and *1 arrives not live* was all that was said. A copy of a members-only page did too. An imported folder was not there, and its item stood at the top.

## Implementation

- **Live as its publish leaves it.** Nothing serves a page yet that only a workspace has, so `exportWorkspace` read it as not live. It now takes that from the plan of the publish (`planWorkspaceMerge`), with the languages it publishes. One that was staged to stay down has no publish in the plan, and still goes as down.
- **Folders.** `foldersFiled` reads the folders kept with what was staged in the workspace (`filed`, 616), which its publish makes, and puts each item in its own, unless somebody has moved it since. The other site makes them at its publish, as before.
- **Renamed, moved and binned** need nothing: a workspace holds no change to a Library folder, and the back office and the API refuse one there (*The Library’s folders are the site’s, and are changed in Main*). One binned in Main is `1078`.
- **Linked workspaces** (730) get the same. That a page made there is live is no longer among what the two ends compare, as each end's publish makes it so, and a site on an earlier release would have seen a difference.
- **An older change** says that such a page isn't live, and it arrives so: a test takes one.
