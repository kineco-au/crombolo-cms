# 1079 — Pages and media keep their order on the other site

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** 1049

## Story

As an editor, I want pages in the same order on every copy of the site, so that menus read the same.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **Put in order while another is made there** by the same change: refused.
- **Put in order in a workspace that is taken while open:** the order isn't in the change at all, unsaid.
- **Put in order, then taken out of Main's bin**, taken while open: refused.
- **What an undo puts back** goes last there.
- **Two items moved into one place** by one change arrive in another order.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Until it is fixed the release notes of 0.117.0 say what is known.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] After each of these the order is the same on both sites, for pages, media and Library items.
- [ ] An order changed on the other site since is still a conflict, as now.
- [ ] Each sequence kept for these passes and is off the list, and stays as a test.
- [ ] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [ ] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
