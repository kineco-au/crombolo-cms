# 661 — Exchange-only holds for merging a staged change

**Epic:** I — Hardening · **Priority:** should · **Size:** S
**Depends on:** —

## Story

As a host that applies changes only through its own tool, I want a person's own sign-in never to merge, open or send back a staged change, so that the setting means what `docs/changes.md` says.

## Context

From the security scan of 2026-12-19 (`docs/scans/2026-12-19-scan.md`), finding S2026-12-19-09.

Under `CROMBOLO_APPLY_CHANGES_BY=exchange` a person's own sign-in can not stage or apply a change (`docs/changes.md:252-256`); the remote asks `mayApplyChanges(principal, config.applyChangesBy, may)`. Story 650 made the workspace routes ask for Apply changes too, but `createWorkspacesApi` is built without `mayApplyChanges` (`server.ts:2556`), so `workspaces.ts:1156` falls back to `holdsApplyChanges`, which ignores the setting.

A change the host's tool staged belongs to that person: they, or any administrator, merge it (`POST {key}/merge`, `POST /merge`), open it to work in (`{key}/editable`) or send it back (`{key}/send-back`) with their own cookie or token.

## Acceptance criteria

- [x] `createWorkspacesApi` is given `mayApplyChanges` as the remote has it, and the fallback is removed so a missing wiring fails the build or the start.
- [x] Each workspace's `mayMerge` answers by it.
- [x] Tests that fail before the fix: with `exchange`, an administrator's own sign-in is refused on merge, editable and send-back of a staged workspace; an exchanged sign-in passes.
- [x] No new command: nothing here is an operation; the commands that reach the route answer the same refusal.
- [x] `docs/release-notes.md` carries it under `### Security`.

## Where it is

Built 2026-12-19, uncommitted on `sec-changes`.

- `createWorkspacesApi` is given `mayApplyChanges(principal, config.applyChangesBy, may)` (`server.ts`), the remote's own check, and the option is required: the `holdsApplyChanges` fallback, and the defaults on `mayMerge` and `viewOf`, are gone, so a missing wiring fails the type check.
- Merge, `editable`, `send-back` and each workspace's `mayMerge` answer by it.
- Test: `tests/changes-management-api.test.ts`, "under applyChangesBy exchange, a staged change is merged, opened and sent back only by such a sign-in (story 661)": the administrator's own sign-in and a sign-in not exchanged for applying are refused with "Apply changes from another copy of the site"; the exchanged one merges. It fails on the code before.
