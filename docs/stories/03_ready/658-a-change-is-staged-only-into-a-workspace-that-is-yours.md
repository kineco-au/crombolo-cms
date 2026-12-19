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

- [ ] Staging `into` a workspace, by key or name, asks `mayUse` for the person, on both routes; a workspace that is not theirs is answered as one that is not there.
- [ ] A source's earlier staged workspace is discarded only by its owner or an administrator; otherwise the new one is staged beside it and the answer says so.
- [ ] `editable=true` asks what `POST {key}/editable` asks.
- [ ] Tests that fail before the fix: each of the three by a second person with Apply changes who is not in the workspace.
- [ ] No new command: nothing here is an operation; the commands that reach the route answer the same refusal.
- [ ] `docs/release-notes.md` carries it under `### Security`.
