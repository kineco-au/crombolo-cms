# 1022 — An import and its undo leave what was changed since

**Epic:** K — Moving content · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 984, 1016

## Story

As an editor, I want an import, and undoing one, to leave the media I changed since, so that my work isn’t written over.

## Context

Found by the random sequences of `938`, 2026-12-29. Each fault is reproduced, in its fewest steps, by a named test in `tests/support/operation-sequences-kept.ts`, which is on the waiting list and comes off it with the fix. None is traced to its line yet.

A page is refused in each of the first two. Media isn’t.

- **A media import writes over text changed since the last one was undone,** unsaid.
- **Undoing a media import bins what was moved elsewhere since,** unsaid.
- **An import staged in a workspace passes over what is in the bin,** unsaid, for pages, media and Library items.
- **The same package imported twice in a day** with no workspace named goes into the first one’s workspace. Seen once, with no test yet.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Media and Library items are held to the rules pages are, by an import and by its undo, straight to Main and staged.
- [ ] An import that finds an item in the bin says so, staged as well as straight to Main.
- [ ] An import that joins an earlier one’s workspace says so before it does, or has its own.
- [ ] Its tests are off the waiting list of `938`, and pass, and five minutes of `bun run docker:test:sequences` find nothing more of its kind.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
