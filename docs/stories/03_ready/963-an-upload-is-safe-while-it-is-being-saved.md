# 963 — An upload is safe while it is being saved

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want the file I am saving to be there afterwards, so that a clean-up or a refused save doesn’t cost me the upload.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- The hourly clean-up deletes each stored upload that no saved version names (`removeUnnamedFileObjects` in `packages/server/src/file-items.ts`), with no allowance for one being saved at that moment. It runs only with version clean-up on, which is off by default.
- Placing an upload deletes its temporary copy before the save commits (`place` and `placeAt` in `media-files.ts`), so a save refused after that can’t be tried again: *has expired or does not exist*.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] The clean-up leaves an upload younger than an hour.
- [ ] A save refused or busy after its upload was placed can be sent again with the same upload.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
