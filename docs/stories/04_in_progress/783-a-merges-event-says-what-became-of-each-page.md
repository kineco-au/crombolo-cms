# 783 — A merge's event says what became of each page

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** after 0.110.0
**Depends on:** none

## Story

As a developer whose site or webhook listens for a workspace's merge, I want the event to say what
became of each page, so that what I tell people is true.

## Context

Asked for by people who host Crombolo, 2026-12-24.

`Crombolo.WorkspaceMerged` (story `400`) carries the workspace and `Change: { Key, Name }` (story `786`
removed `Choices`), and names no page. A listener that announces "these pages are live" has to read the change and work it
out, and may announce a page the merge took down. Story `778` makes that more common: from *Publish to
Main*, unpublishing and scheduling are each a merge now.

Two events come close, and neither answers it:

- **The page's own events,** `Crombolo.ContentPublish` among them, are raised by every publish, a
  merge's included ([`webhooks.md`](../../webhooks.md)). They do not say which merge they belong to.
- **`Crombolo.ChangePublished`** carries `Change.Kind`, and is about one page's change, not a
  workspace's.

The merge knows all of it as it writes: `workspace-merge-run.ts` holds the pages it publishes and
schedules when it calls `announceMerged`.

## Decisions

Taken by the maintainer, 2026-12-24:

1. **One entry for each outcome.** `Pages` holds an entry for each thing the merge did to a page:

   ```json
   "Pages": [
     { "Key": "…", "Name": "Prices", "Did": "published", "Cultures": ["en", "de"] },
     { "Key": "…", "Name": "Prices", "Did": "scheduled", "Cultures": ["da"], "PublishAt": "2027-01-04T08:00:00.000Z" },
     { "Key": "…", "Name": "Old offer", "Did": "unpublished" }
   ]
   ```

   Languages treated the same share an entry, so most pages have one. An entry for each page, holding a
   list for each outcome, was offered and not chosen.
2. **Moved and deleted pages are listed too,** so that a live page a merge deletes is said. `Did` is one of
   `published`, `unpublished`, `scheduled`, `changed`, `moved` and `deleted`.

Taken as defaults, not asked:

- **`changed`** is a page saved in Main and not published by the merge. It is not said beside another
  outcome of the same page.
- **A new order alone is not listed,** as no page's content or address changes.
- **Media, Library items, types and code are left out.** The change names them.
- **Up to 1,000 entries,** with `PagesMore` when there are more, as a Library event's `UsedBy`.
- **Times are in UTC,** and `Cultures` is left out for a page that does not vary by language.

## Acceptance criteria

- [x] `Crombolo.WorkspaceMerged` carries `Pages` as decided: each page the merge published, unpublished,
      scheduled, changed without publishing, moved or deleted, with its languages where it varies and the
      times set, in UTC.
- [x] Languages with the same outcome share an entry; two with different times have one each.
- [x] A merge that writes more than 1,000 entries sends the first 1,000 and `PagesMore`.
- [x] The same for a merge made by the last approval, one at a later time included, for *Publish to
      Main* and each item of its menu, and for a merge from the command line or another site.
- [x] Where several workspaces are merged as one, each one's event names its own pages.
- [x] What it says is what Main holds after the merge: a page published in the workspace that the merge
      left unpublished is not called published.
- [x] Nothing the event carried before changes. A webhook, the site's `events` and an extension's
      handler written for 0.110.0 go on working, and a test holds the old fields.
- [x] A merge that is refused, or tried with nothing written, raises nothing, as today.
- [x] No new command: this adds to an event and is no operation of its own.
- [x] `docs/webhooks.md` and the release notes.
- [x] Tests on SQLite and Postgres.

## Notes for the build

- `workspace-merge-run.ts` keeps `{ key, name, published, unpublished }` for each page and drops the
  languages. The languages are at hand where it publishes (`pagePlan.publish.cultures`) and where it sets
  times (`timed`, and the schedules of the workspace and of staged changes).
- Moves and deletes are in `done`, by kind.
- It is one list over all the workspaces merged together, so what each did has to be kept apart before
  `announceMerged` is called for each.
- `recordWorkspaceEvent` writes the facts and the webhook's payload is made from them: an event queued
  before the upgrade has no `Pages`, and is sent as it was.

## Implementation

- `packages/content/src/merged-pages.ts`: `PageOutcome`, one thing done to a page in one
  language or none; `scheduledOutcomes` turns a schedule's entries into them (times made UTC,
  an entry with no time dropped); `mergedPages` makes the event's entries: a deleted page is
  only `deleted`, `changed` only where nothing else was done, a language's last schedule stands,
  languages with the same outcome and times share an entry, sorted.
- `workspace-merge-run.ts` keeps an outcome list for each workspace merged (`said`): `apply`
  adds `changed` where it saves a page, `published` and `unpublished` with the languages where it
  does them, `moved` and `deleted` (`trash` and `delete`) from the pending moves, documents only;
  `schedule` adds `scheduled` for whatever schedule it sets: the workspace's, a staged change's,
  and an approval's for a later time (`timed`). A page the merge made and left in the bin is
  dropped, as from its change. Each workspace's list goes to its own `announceMerged`.
- `WorkspaceRepository.announceMerged` takes the pages; `recordWorkspaceEvent` keeps the first
  `MERGED_PAGES_MOST` (1,000) as `pages` and the rest's count as `pagesMore`. `MergedPage` and
  `MERGED_PAGES_MOST` are in `@crombolo/data`.
- `webhookPayload` (`packages/server/src/webhooks.ts`) adds `Pages: [{ Key, Name, Did,
  Cultures?, PublishAt?, UnpublishAt? }]` and `PagesMore` when the facts have them, whichever
  payload; facts without them, as queued before the upgrade, give the payload as it was.
  `siteEventOf` is unchanged.
- Every merge reaches `runWorkspaceMerge` through `node-operations.ts`'s merge: the back
  office, *Publish to Main* and its menu (a workspace merged at once), the last approval, the
  API a remote profile or another site calls, and the command line.
- Chosen in the build: a `scheduled` entry carries `UnpublishAt` for a take-down time, beside
  or instead of `PublishAt`; a schedule entry the merge clears (no time) says nothing;
  `changed`, `moved` and `deleted` carry no `Cultures`; a page published then binned in the
  workspace is only `deleted`.
- Tests: `tests/workspace-merged-pages.test.ts` (both databases: every outcome with languages
  and times, several merged as one, Main after, refused and rehearsed, the 1,000 cap, the pure
  rules, the payload old and new); `tests/workspace-merged-pages-cli.test.ts` (SQLite, as every
  local-site CLI test: `--merge` now, `--descendants`, `--at`, `unpublish --merge`, and
  `workspace merge`); `tests/workspace-requests.test.ts` (the last approval, now and for a later
  time).
