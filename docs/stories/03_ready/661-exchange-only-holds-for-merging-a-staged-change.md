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

- [ ] `createWorkspacesApi` is given `mayApplyChanges` as the remote has it, and the fallback is removed so a missing wiring fails the build or the start.
- [ ] Each workspace's `mayMerge` answers by it.
- [ ] Tests that fail before the fix: with `exchange`, an administrator's own sign-in is refused on merge, editable and send-back of a staged workspace; an exchanged sign-in passes.
- [ ] No new command: nothing here is an operation; the commands that reach the route answer the same refusal.
- [ ] `docs/release-notes.md` carries it under `### Security`.
