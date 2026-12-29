# 1076 — What is taken down on one site stays down on the other

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 1049

## Story

As an editor, I want a page I took down to stay down on every copy of the site, so that visitors don't read what I withdrew.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **One language taken down** goes live again on the other site with the next change to the page.
- **A take-down undone, and that undo undone:** the page stays public there. Only a note says so.
- **A publish undone:** the same.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A change to a page never brings back a language that is down on the site it came from and that the change doesn't bring back.
- [ ] An undo that takes something down takes it down on the other site.
- [ ] `793` holds: what is down on the other site alone stays down.
- [ ] Each sequence kept for these passes and is off the list, and stays as a test.
- [ ] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [ ] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
