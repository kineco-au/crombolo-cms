# 1055 — Publishing a page beneath one that is down in Main says so

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1017, 1039

## Story

As an editor, I want to be told when what I publish can’t be seen yet, so that I don’t think it is live.

## Context

Found 2026-12-29 by the sequences of `938` on the branch of `1017`. Not yet looked into: it may be a rule of the test’s.

**Pages:** `Main: unpublish Above`, `one workspace: unpublish Item`, `one workspace: publish Item`. The publish says it is done, though what Item is in isn’t live.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] It is settled as a fault or as a rule of the test’s that was wrong, with why written here.
- [ ] If it is a fault, a page published in a workspace beneath one that is down is answered as it is in Main.
- [ ] It is kept by name among the sequences.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
