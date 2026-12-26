# 911 — Clearing a schedule publishes nothing

**Epic:** C — The backoffice, end to end · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 874

## Story

As an editor, I want a schedule I clear to be cleared and nothing else, so that a change I am still writing doesn't go live.

## Context

Found while trying `874`'s walkthrough of a page's history, 2026-12-26. The maintainer asked for every bug found to be fixed in 0.116.0.

Seen twice: change a page's title, *Schedule publish* for a day ahead, open *Schedule publish* again, clear the date and choose *Schedule publish*. The page is published at once, with the new title.

The screen sends `PUT /document/{id}/publish` with a schedule whose two times are null. `publish` (`packages/content/src/operations.ts`) takes an entry with no publish time ahead as *publish now*, and
`readSchedules` (`packages/api-management/src/handlers/document.ts`) gives an empty schedule and no schedule the same shape. From reading, giving only an *Unpublish at* time publishes the draft too, and
Library items do the same.

**Decided** (2026-12-26): an entry that carries a schedule only sets or clears times. One that carries none publishes now, as today.

## Acceptance criteria

- [ ] A test shows each first: a schedule cleared, only a time to unpublish given, on a page and on a Library item, in one language and in several.
- [ ] A schedule cleared leaves the draft a draft and what is live as it was. Only a time to unpublish sets that time and publishes nothing.
- [ ] One request that publishes one language now and schedules another does each to its own.
- [ ] Setting or clearing a schedule needs what it needs today, and is held to a workflow, `mainWorkspaceOnly` and an approval as today; in a workspace too.
- [ ] A time already past, and a time taken from an older caller, are answered as today, or the story says what changed.
- [ ] `crombolo content schedule` and `unschedule` are tried for the same, here and with `--profile`. No new command.
- [ ] The docs say so, with tests on SQLite and Postgres, and release notes that say what changes for a script that sends an empty schedule to publish.
