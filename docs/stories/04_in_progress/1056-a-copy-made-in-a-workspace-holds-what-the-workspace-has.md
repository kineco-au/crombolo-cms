# 1056 — A copy made in a workspace holds what the workspace has

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1017, 1039

## Story

As an editor, I want a copy to hold what I see beneath the page I copy, so that nothing I didn’t copy is in it.

## Context

Found 2026-12-29 by the sequences of `938` on the branch of `1017`: seen once, on an earlier commit, and not tried again.

**Pages:** `one workspace: copy Members`, `Main: move Members`, `one workspace: copy Target`. Something extra is there.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] It is tried again on `main` first, and settled as a fault or as a rule of the test’s that was wrong, with why written here.
- [ ] If it is a fault, a copy holds what the workspace shows beneath the page, and nothing else, for pages and Library folders.
- [ ] It is kept by name among the sequences.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
