# 963 — An upload is safe while it is being saved

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want the file I am saving to be there afterwards, so that a clean-up or a refused save doesn’t cost me the upload.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Reproduced as it was built (Implementation).

- The hourly clean-up deletes each stored upload that no saved version names (`removeUnnamedFileObjects` in `packages/server/src/file-items.ts`), with no allowance for one being saved at that moment. It runs only with version clean-up on, which is off by default.
- Placing an upload deletes its temporary copy before the save commits (`place` and `placeAt` in `media-files.ts`), so a save refused after that can’t be tried again: *has expired or does not exist*.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] The clean-up leaves an upload younger than an hour.
- [x] A save refused or busy after its upload was placed can be sent again with the same upload.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing test showed** (`tests/uploads-kept.test.ts`): a clean-up run between a File's upload being placed and its save committing left a File with no body. A save refused after placing (a second upload that had expired, or the database busy) couldn't be sent again, for pages, media and Files alike.

**The clean-up** (`removeUnnamedFileObjects`) notes when it first saw each upload unnamed, in `key_value` under `Crombolo.UnnamedFileUploads`, and removes it an hour or more after. A media store says no file's age, and a site may bring its own, so the age is the clean-up's to keep. An old upload therefore goes one
run later than before.

**A save** copies its upload into place, and deletes the temporary one through `afterCommit` (`file-intake.ts`), so one rolled back keeps it. A server that stops between the two leaves it to expire after a day.
