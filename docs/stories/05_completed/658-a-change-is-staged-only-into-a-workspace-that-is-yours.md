# 658 — A change is staged only into a workspace that is yours

**Epic:** I — Hardening · **Priority:** should · **Size:** S
**Depends on:** —

## Story

As someone working in a workspace, I want nobody outside it to stage a change into it or discard it, so that what I merge is what I and the people I shared it with put there.

## Context

From the security scan of 2026-12-19 (`docs/scans/2026-12-19-scan.md`), finding S2026-12-19-06.

- `changes/from-site?into=<key>` (`change-transfer.ts:2926-2937`) takes any open workspace by key, staged or not, the caller's or not. The bundle is written into it and `setStaged(…, true)` (line 1428) makes it read-only to its owner, needing Apply changes to merge.
- `source=<name>` discards whichever workspace that source staged before (line 2933), whoever owns it.
- `PUT changes?stage=true&into=<key>` (`remote-changes.ts:488-502`) asks only that `into` is a staged workspace; `editable=true` then opens it to work in, where the back office's `POST {key}/editable` asks membership.

It needs Apply changes and the workspace's key. What is injected is later merged under the owner's rights.

## Acceptance criteria

- [x] Staging `into` a workspace, by key or name, asks `mayUse` for the person, on both routes; a workspace that is not theirs is answered as one that is not there.
- [x] A source's earlier staged workspace is discarded only by its owner or an administrator; otherwise the new one is staged beside it and the answer says so.
- [x] `editable=true` asks what `POST {key}/editable` asks.
- [x] Tests that fail before the fix: each of the three by a second person with Apply changes who is not in the workspace.
- [x] No new command: nothing here is an operation; the commands that reach the route answer the same refusal.
- [x] `docs/release-notes.md` carries it under `### Security`.

## Where it is

Built 2026-12-19, uncommitted on `sec-changes`.

- `changes/from-site` (`stageSite`): `into` by key names a workspace only when the person is in it (`isWorkspaceMember`); any other key is answered as one that is not there, so the site is staged into a new workspace of theirs. A source's earlier stagings (`ChangeSourceRepository.stagedAllFrom`, which replaces `stagedFrom`) are discarded only by their owner or an administrator; anyone else's is staged beside it, with a note saying so.
- `PUT changes?stage=true&into=` (`remote-changes.ts`) takes only a staged workspace the person is in, otherwise 404 as before. `editable=true` then needs nothing more: the workspace is theirs and the route has already asked "Apply changes", which is what `POST {key}/editable` asks.
- Administrators are not exempt from `into`: they discard any earlier staging, as they discard any workspace, but stage only into one they are in.
- Test: `tests/site-staging.test.ts`, "a change staged into someone else's workspace (story 658)", the three cases by an editor with "Apply changes"; it fails on the code before.
