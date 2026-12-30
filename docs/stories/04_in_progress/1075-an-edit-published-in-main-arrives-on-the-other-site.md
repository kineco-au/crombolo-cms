# 1075 — An edit published in Main arrives on the other site

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 1049

## Story

As somebody who runs two copies of a site, I want each edit that went live on one to go live on the other, so that I don't find out from a visitor that it didn't.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **Saved as a draft, then published, on a page with languages:** the edit never arrives, and nothing says so.
- **A page with an unpublished edit both sites have**, then changed in a workspace: a conflict where nobody changed anything.
- **A page with an unpublished edit**, then moved to the bin, or changed by a second workspace: refused.
- **A page live with a newer draft, brought back by an undo:** it isn't live on the other site.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] What a publish makes live is carried whole, though it was saved as a draft by an earlier change, in each language and for what languages share.
- [ ] A draft that is not live is left as the answer says (`793`), and is no conflict where the other site has the same.
- [ ] A page brought back by an undo is live there as it is here, with its draft.
- [ ] Each sequence kept for these passes and is off the list, and stays as a test.
- [ ] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [ ] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
