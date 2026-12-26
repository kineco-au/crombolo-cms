# 843 — `--keep-edits` replaces a workspace nobody has opened

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.114.0
**Depends on:** 834

## Story

As someone staging a site's changes from a script, I want `--keep-edits` to work each time, so that the script needs no
way round when nobody has touched the workspace.

## Context

A staged workspace is locked until someone opens it to work in, and `--keep-edits` is refused while it is, though nobody
can have edited it. **Decided** (2026-12-26): it is replaced, there being nothing to keep, and stays locked.

## Acceptance criteria

- [x] `--keep-edits` over a locked staged workspace replaces it, as staging without the option does, and leaves it locked.
- [x] The answer says that it was replaced and not merged, in words and with `-o json`.
- [x] One waiting for approval, approved or scheduled is refused, as now.
- [x] One opened between the check and the write is merged or refused, never replaced.
- [x] One sent back after approval, whose locked state may hold decisions, keeps them or is refused.
- [x] `--dry-run` says which it would be.
- [x] No new command: `crombolo changes stage`, here and with `--profile`, run by a test.
- [ ] `docs/changes.md` says so, with tests on SQLite and Postgres and release notes.

## Implementation

- `packages/server/src/staging-again.ts`: once the workspace's row is held, one still as it came is replaced (`replaced`), in
  the transaction and under the locks a merge has. `stage` takes `anew` for it: all or nothing, into a workspace it opens there.
- **Opened between the check and the write:** the decision is made on the row as it is held, not as it was found.
  `POST workspaces/{key}/editable` runs in a transaction and holds the row too, so it comes before the replacement, which then
  merges, or after it, and answers `404`. On SQLite a lone statement could otherwise run in the middle of the replacement.
- **Sent back after approval** is refused, with any that was ever sent: *"CI" is locked and was sent for approval before*. Its
  marks and notes are the approvers', and replacing it would delete them. Opened to work in, it is merged into and keeps them.
- **Refused for the same reason,** beyond the criteria: one with comments, one in a release, one holding another change, and one
  the source was staged into over somebody's own edits. The staging now keeps whether it opened its workspace (`alone`); one
  from before 0.114.0 does not say, so its contents are compared with what was staged.
- **Only its owner or an administrator** replaces it, as when staging without the option discards one.
- **It is a new workspace,** with a new key: its members, groups, colour and preview links go with the old one, as without the option.
- Tests: `tests/site-staging-again.test.ts`, "a source staged again where nobody has opened its workspace", and
  `tests/workspace-cli.test.ts`. Postgres is CI's.
