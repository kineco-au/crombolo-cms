# 1078 — What a change puts in the bin is in the bin on the other site

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1049

## Story

As an editor, I want what I deleted to be gone from every copy of the site, so that visitors can't still read it on one.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **Moved into a page that the same change bins or deletes:** it stays live at its old place on the other site, unsaid.
- **Put in order and binned by one change:** a server error (`stageOrder`).
- **A Library folder binned in Main** isn't carried, unsaid.
- **An undo that puts something back in the bin** isn't taken.
- **Media binned by hand, deleted by a workspace, and that undone:** it comes out of the second's bin.
- **Deleted for good out of the first's bin, then what it was in is taken out:** it comes out with it on the second. By `430` it is in the bin there, and stays there.
- **Binned by itself out of what is in the bin, in a workspace taken while open:** it stays inside the other there.
- **Changed and binned by a workspace:** another name or file in the second's bin than in the first's. `1040` sends a deletion alone; what the bin then holds is to be the same, or the docs say why it isn't.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

**More that look like this, found 2026-12-30** by the seeds while `1075` to `1077` were built, which the patterns of this story don't yet match. Each is to pass here, or be shown to be another fault and given a story:

- `pages`: `another: bin Below`, `another: go live`, `one workspace: delete Below`, `one workspace: go live`, `Main: undo step 4` (seed 777384256).
- `media`: `Main: bin Above`, `another: delete Below`, `another: go live`, `Main: restore Above` (seed 777384282).
- `media`, taken while open: `one workspace: delete Deep`, `Main: bin Below`, `one workspace: go live`, `Main: move Below` (seed 777386565).
- `mixed`: `another: renameDanish Rare`, `one workspace: bin Rare`, `one workspace: renameDanish Rare`, `one workspace: go live`, `Main: restore Rare`. The name then conflicts (seed 314188027).

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Until it is fixed the release notes of 0.117.0 say what is known.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] After any change is taken, what is in the bin on one site is in the bin on the other, by itself or within what it was binned with, except as `430` says.
- [ ] Nothing that is binned or deleted on the first site is live on the second without the answer naming it.
- [ ] Each sequence kept for these passes and is off the list, and stays as a test.
- [ ] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [ ] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
- [ ] The four sequences found on 2026-12-30, in the context above, pass with the second site or are each in a story of their own.
