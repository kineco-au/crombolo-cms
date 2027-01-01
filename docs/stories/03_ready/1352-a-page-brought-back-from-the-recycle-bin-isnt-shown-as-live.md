# 1352 — A page brought back from the recycle bin isn't shown as live in its history

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1151

## Story

As an editor, I want a page's history to say *Live* only for what visitors see, so that I don't take a page for published when it isn't.

## Context

Found by reading, 2027-01-01, while `1306` was built. Not tried in the back office yet.

A published page is put in the recycle bin and restored. It is live nowhere, but its last published version is marked *Live* in **History**. `crombolo content history` says `live` too, and the Management API answers `isCurrentPublishedVersion: true`. A page that varies by language isn't marked so in the tab.

Binning clears `document.published` and leaves `document_version.published` (`packages/data/src/repositories/documents.ts`). Unpublishing clears both.

## Plan

1. A test that fails first: publish, bin, restore, and read the history in the back office's route, the command and the Management API.
2. A version is said to be live only while the page is published. So pages that were restored before are right as well, with no migration.
3. Look for whatever else reads the version's mark alone.

## Acceptance criteria

- [ ] After a page is binned and restored, no version of it is said to be live in the tab, the command or the Management API, on SQLite and Postgres.
- [ ] The same where it was restored before the upgrade.
- [ ] A page that is published, and one with a newer draft, are marked as they are now. So is one that varies by language.
- [ ] No command and no operation is added, so nothing joins the pairs and sequences of 938.
- [ ] A release note.
