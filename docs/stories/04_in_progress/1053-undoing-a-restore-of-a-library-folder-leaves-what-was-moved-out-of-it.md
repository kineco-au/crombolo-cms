# 1053 — Undoing a restore of a Library folder leaves what was moved out of it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1015, 1018

## Story

As an editor, I want an undo to touch only what it is undoing, so that an item I moved elsewhere since isn’t put in the recycle bin.

## Context

Found 2026-12-29 by the sequences of `938` on the branch of `1015`: Library, seed 244841080.

`Main: bin Above`, `Main: undo step 1`, `Main: move Before`, `Main: undo step 2`. What was moved out since is binned by itself.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] The undo leaves what was moved out where it is, or is refused naming it, as an undo of a restore is for pages and media.
- [ ] It is kept by name among the sequences.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
