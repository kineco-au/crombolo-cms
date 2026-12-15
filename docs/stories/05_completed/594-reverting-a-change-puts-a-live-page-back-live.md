# 594 — Reverting a change puts a live page back live

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M
**Depends on:** 592

## Story

As an editor, I want reverting a change to leave a page served as it was before the
change, so that undoing an edit to a live page does not take the page off the site.

## Context

Found while building `593`, 2026-12-15; read, not run.

- A change a person makes records each page through `ChangeRepository.#recordPage`
  (`packages/data/src/repositories/changes.ts`), which writes
  `content_transfer_change.before_published_event_id` as `null` every time, and so does
  the merge's own record of a page.
- `revertRun` (`packages/transfer/src/revert.ts`) rolls a page back to `before_event_id`
  and then publishes it only where `before_published_event_id` is set, and unpublishes it
  otherwise.
- So reverting a direct edit, a merge, or an approval's change (`593`) to a page that was
  live before the change takes the page down, where it should serve what it served.
  An applied bundle's run records the published event, so its revert is right.

## More found while planning

Read 2026-12-15, not run.

- **The live version moves before the page is recorded.** A publish, take-down or
  approval records its page in its change after the write (`publishedBy`, `placed`,
  `approvalOf`), so the page's live version read then is the new one. An event already
  carries what stood before where it cannot be read after: `deleted` its `was`, `moved`
  its `from` (story `411`).
- **Each language has its own live version** (`document_culture_variation.published_event_id`);
  `before_published_event_id` is one number, the page's (`document_version.published`).
- **The revert publishes the wrong content, applied bundles included.** `revertRun`
  rolls the page back to `before_event_id`, where the change found it, and publishes
  that. A page with unpublished edits when the change came puts those edits live. It
  publishes every language (`publish(key, null)`), live before or not.

## Decisions

Taken 2026-12-15, each asked on its own:

1. **What each language served is kept as a row per language,** in a new table
   `change_published_before(change_id, language_id, event_id)`, `language_id` null for a
   page that does not vary. `before_published_event_id` is still written, for the page.
2. **Every run's revert is fixed,** applied bundles' as well as people's changes: one
   revert, one behaviour.
3. **A revert loses no work.** One refused today because the page was saved since stays
   refused. A draft the page had when the change came is put back, unpublished, on top
   of what goes live. Every step is a new version, so the change's content stays in the
   history.

## Plan

1. **Migration** (expand, named in the release it ships in): `change_published_before`,
   keyed by `content_transfer_change.id` and `language_id`, with its rewind in every test
   helper.
2. **Read before the write.** `published`, `unpublished`, `savedAndPublished`,
   `createdAndPublished` and `branchPublished` events carry `served: { [culture | '']:
   eventId | null }` read before the write, as `deleted` carries `was`. A rollback's too.
3. **Recorded once, when a page first enters a change** (`#recordPage` and the merge's
   record): from the event's `served` where it has one, otherwise as the page stands,
   since a save moves nothing live. A page already in the change keeps its first.
   `approvalOf` takes it from its event. An applied bundle's run, and a revert's own run,
   write it from `eventMarkers` per language as they record each page.
4. **The revert** (`revertRun`), per page, in tree order:
   - each language live before: its values as of the version it served (592's
     one-language rollback), published in that language alone;
   - each language not live before: unpublished in that language;
   - then the draft as the change found it (`before_event_id`) put back where it differs
     from what was just published, unpublished;
   - a run from before the migration, with no rows, falls back to the page's
     `before_published_event_id` as one version for every language, and to unpublishing
     where it is null, as now.
5. **Tests** (both databases): an edit, a merge, an approval's change and an applied
   bundle, each reverted, on a page live before (it stays live, serving what it served),
   a page never published (unpublished), a page with an unpublished draft when the change
   came (the draft is back, unpublished, and nothing of it went live), and a page live in
   one language of two (the other stays unpublished). A revert of the revert.
6. **Command line:** `crombolo revert <change> --yes` runs the same revert; its test on a
   running site checks a live page stays live. No new command.
7. **Docs:** `docs/changes.md` says what a revert leaves live and that it loses no draft;
   the release notes, with the migration.

## Acceptance criteria

- [x] A change a person makes, a merge and an approval's change record the event each
      page was serving before it, where it was live
- [x] Reverting any of them, or an applied bundle, leaves each language live before the
      change live, serving what it served then, and one not live before not live
- [x] A draft the page had when the change came is back after the revert, unpublished,
      and none of it went live
- [x] `crombolo revert <change> --yes` leaves the page the same, with a test against a
      running site; no new command
- [x] Unit tests on SQLite and Postgres, for an edit, a merge and an approval's change to a
      live page and a page never published
- [x] `docs/changes.md` says what a revert leaves live

## Implementation

- **Migration 123** (`change-published-before.ts`): `change_published_before`, a row per
  language for each page of a change; a null event is a language not live. No rows means a
  run from before it, reverted as it was then.
- **Read before the write:** `eventMarkers` gives what each language serves (`PageMarkers`,
  `served-before.ts`), and the operations read it before each write, so every event carries
  `stood`. `#recordPage` takes a page's "before" from it, in place of a guess from the last
  change. Merges, imports, replaces and reverts record the same.
- **The revert** (`restoreServed`, `revert.ts`): brings back and publishes what each language
  served, takes down the rest, then puts the draft back unpublished.
- **The recycle bin** leaves `document.edited` as it was, as an unpublish does: a reverted
  delete passed to another site was refused for unpublished changes that were not there.
- **Cleanup** keeps the versions a change says were served.
- **Correction to the context above:** a merge did record the page's live version. Its
  revert's fault was an applied bundle's: it published the waiting draft, in every language.
- **Tests:** `tests/revert-serves.test.ts`, an approval in `tests/approvals.test.ts`, and
  `crombolo revert` against a running site in `tests/undo-cli.test.ts`.
