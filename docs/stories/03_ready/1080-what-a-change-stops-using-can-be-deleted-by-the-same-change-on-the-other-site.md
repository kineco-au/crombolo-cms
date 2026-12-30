# 1080 — What a change stops using can be deleted by the same change on the other site

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1049

## Story

As an editor, I want to take a picture off a page and delete it in one go, so that the other site takes both.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **An item and its last use removed by one change:** refused, as still used there (`usersOf` reads Main as it is, not as the change leaves it).
- **An item binned with what uses it:** the same.
- **A field taken from a type and its item binned**, taken while open: refused as changed there since.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

One look at who uses an item is shared with `1041` and `1063`.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Until it is fixed the release notes of 0.117.0 say what is known.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] What the same change leaves unused is not in the way of deleting it.
- [ ] What still uses it there, and isn't in the change, is still in the way, by name (`1041`, `1043`).
- [ ] Each sequence kept for these passes and is off the list, and stays as a test.
- [ ] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [ ] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
