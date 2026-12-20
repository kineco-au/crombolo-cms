# 659 — A change's media waits for the merge

**Epic:** I — Hardening · **Priority:** should · **Size:** M
**Depends on:** —

## Story

As the owner of a site, I want the files a change carries to replace nothing until it is merged, so that staging or only checking a change never alters what visitors are served.

## Context

From the security scan of 2026-12-19 (`docs/scans/2026-12-19-scan.md`), finding S2026-12-19-07.

At staging, every file under the bundle's `media/` is put into Main's media store (`change-transfer.ts:1302-1305`, `media.store.put`), whether or not a page of the change names it (`change-bundle.ts:281`). Nothing puts it back on a refusal, a discard, or the "staged and set aside again" check (`remote-changes.ts:455`), so `crombolo workspace push` without `--yes`, which sends `?check=true`, does it too.

A bundle with `media/<an existing folder>/<an existing name>` replaces a published file's bytes with no merge, no review and no Media permission. It needs Apply changes. While story 655 is open it adds little; once that is fixed it is the way round the merge's checks.


## Decision (2026-12-19)

**Held apart until merged.** A staged change's media is stored under the workspace's own key, served only in that workspace's preview, and moved into the live store when the merge succeeds, checked as a media change (`media:update`, the media start folder). A refusal or a discard deletes it. Nothing live changes before the merge.

## Acceptance criteria

- [x] The decision is recorded in `docs/changes.md`.
- [x] Staging, checking, refusing and discarding a change leave every existing media file's bytes as they were.
- [x] A change's media that replaces an existing file is checked at the merge as a media change is (`media:update`, the start folder).
- [x] Only media a page, Library item or media item of the change names is taken; the rest is refused or dropped, and the answer says which.
- [x] Tests that fail before the fix: `?check=true` with a bundle naming an existing media path leaves the file unchanged; a discard does too.
- [x] No new command: nothing here is an operation; the commands that reach the route answer the same refusal.
- [x] `docs/release-notes.md` carries it under `### Security`.

## Where it is

Built 2026-12-19 on `sec-approvals`, not yet merged.

- `packages/server/src/staged-media.ts`: a staged change's files are held at `.staged/<workspace>/<key>` in the media store, a reserved folder no address reaches (`isSafeMediaKey` takes it, as `.temp`). `stagedMediaRefusals` asks `media:update` at the owning item's place for each file that would replace one already there; `promoteStaged` puts them live; `sweepStaged` clears what a workspace no longer open holds.
- Staging (`change-transfer.ts`) holds them instead of writing them live, holds none for a check, takes only files the change's own items name, and notes the rest ("… is named by nothing it carries, and was left out.").
- The merge's `run` (`node-operations.ts`) refuses a replacement the person may not make before anything is written, puts the files live after, and sweeps; the preview lists the same (`stateRefusals`).
- A workspace's own site serves its staged file in place of Main's, never cached (`serveMedia`, `server.ts`).
- Cleared lazily: a refused or discarded workspace's files go at the next staging or merge, never live in between.
- Tests in `tests/change-transfer.test.ts`, "a change's media waits for the merge": check and stage leave a live file as it was and the merge replaces it; a discard leaves it; an unnamed file is left out and said; a replacement is refused to someone without Media. The first three fail before the fix; the fourth's words are new.
