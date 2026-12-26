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

- [x] A test shows each first: a schedule cleared, only a time to unpublish given, on a page and on a Library item, in one language and in several.
- [x] A schedule cleared leaves the draft a draft and what is live as it was. Only a time to unpublish sets that time and publishes nothing.
- [x] One request that publishes one language now and schedules another does each to its own.
- [x] Setting or clearing a schedule needs what it needs today, and is held to a workflow, `mainWorkspaceOnly` and an approval as today; in a workspace too.
- [x] A time already past, and a time taken from an older caller, are answered as today, or the story says what changed.
- [x] (`content publish --at`: there is no `content schedule`.) `crombolo content schedule` and `unschedule` are tried for the same, here and with `--profile`. No new command.
- [x] The docs say so, with tests on SQLite and Postgres, and release notes that say what changes for a script that sends an empty schedule to publish.

## Implementation

`readSchedules` marks an entry sent with no `schedule`, and `packages/content/src/schedule.ts` holds the rule: `publishesNow` for an
entry so marked or whose time to publish is past; any other only has its times set or cleared. Pages and Library items share it; media and blueprints have no publish.

- **What is said.** `scheduleDid` gives *Publishing scheduled*, *Unpublishing scheduled* or *Schedule cleared* to the message
  and the history. The audit log has the action `Schedule` for times cleared or only a time to come down; a time to go live stays `Publish`.
  A subscriber is told of neither of the first two, and an item only scheduled raises no `ElementPublish` webhook. A change that clears a schedule is of kind `schedule`.
- **Rights.** Checked before the rule, as before: a publish refused is refused whatever its `schedule`
  (`tests/schedule-cleared.test.ts`; `tests/content-hosted.test.ts` for a workflow, `tests/language-permission.test.ts` for a language).
- **In a workspace** nothing changed: a page there takes times only, and a Library item's are refused.
- **The command line** never sent an empty schedule to publish: `content publish --at`, `unpublish --at` and `unschedule` set
  times alone, here and with `--profile` (`tests/schedule-cleared-cli.test.ts`).
- **Left as it was:** one request that names a time for every language and for one language too.
