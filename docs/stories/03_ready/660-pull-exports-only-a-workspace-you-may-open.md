# 660 — Pull exports only a workspace you may open

**Epic:** I — Hardening · **Priority:** should · **Size:** S
**Depends on:** —

## Story

As someone working in a private workspace, I want only the people it is shared with, and administrators, to pull it, so that Pull is not a way to read anyone's unfinished work.

## Context

From the security scan of 2026-12-19 (`docs/scans/2026-12-19-scan.md`), finding S2026-12-19-08.

`GET …/workspaces/{key}/change` (`remote-changes.ts:262-277`, on the remote at the `read` level and under the back office's own path) asks the Pull permission and that the workspace is open. `mayUse` is never asked, and `exportWorkspace` (`change-transfer.ts:915`) takes no principal. The whole workspace comes back as a change: its pages, files and media.

It needs `Crombolo.Remote.Pull`, with no Site area, and the key, which is the host label of every workspace address and link and is in the audit log.

## Acceptance criteria

- [ ] The route asks what reading the workspace asks: its owner, a member, a shared group, someone it is shown to held to what they may read, or an administrator. Anyone else is answered 404, as the workspace routes do.
- [ ] `crombolo workspace pull` says the same.
- [ ] Tests that fail before the fix: a person with Pull who is not in a private workspace gets 404; a member and an administrator still get the change.
- [ ] No new command: nothing here is an operation; the commands that reach the route answer the same refusal.
- [ ] `docs/release-notes.md` carries it under `### Security`.
