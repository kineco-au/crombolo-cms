# 843 — `--keep-edits` replaces a workspace nobody has opened

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** to be decided
**Depends on:** 834

## Story

As someone staging a site's changes from a script, I want `--keep-edits` to work each time, so that the script needs no
way round when nobody has touched the workspace.

## Context

A staged workspace is locked until someone opens it to work in, and `--keep-edits` is refused while it is, though nobody
can have edited it. **Decided** (2026-12-26): it is replaced, there being nothing to keep, and stays locked.

## Acceptance criteria

- [ ] `--keep-edits` over a locked staged workspace replaces it, as staging without the option does, and leaves it locked.
- [ ] The answer says that it was replaced and not merged, in words and with `-o json`.
- [ ] One waiting for approval, approved or scheduled is refused, as now.
- [ ] One opened between the check and the write is merged or refused, never replaced.
- [ ] One sent back after approval, whose locked state may hold decisions, keeps them or is refused.
- [ ] `--dry-run` says which it would be.
- [ ] No new command: `crombolo changes stage`, here and with `--profile`, run by a test.
- [ ] `docs/changes.md` says so, with tests on SQLite and Postgres and release notes.
