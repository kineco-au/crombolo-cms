# 1025 — Every change finished in Main is announced

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who hosts Crombolo, I want to hear of every change finished in Main, so that none stays in Main only and stops a later one from being passed on.

## Context

Reported by people who host Crombolo, 2026-12-29, who tried each on 0.116.0 and counted the events. Read in the code here, not yet reproduced.

`388` raises `Crombolo.ChangePublished` for a change made in Main, once it is finished. Two leave a finished change, of kind `edit`, and no event:

- **A dictionary file imported** (`POST /dictionary/import`). A later workspace that touches the dictionary is then refused where it is passed on: *content/dictionary.jsonl is not as the change found it*.
- **An empty Library folder moved to the bin.** One with items in it is announced. The empty one is passed over on purpose, *no news there* (`createElementEventSink` in `packages/server/src/content-events.ts`), but its change is still recorded and closed.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Every change made in Main that ends finished raises `Crombolo.ChangePublished` once, in its own transaction, with `By`, `Tool`, `Kind` and `Needs` as `388`, `395` and `411` have them. A binned folder is `Kind: delete` with its name, empty or not.
- [x] A dictionary import is announced once however many words it brings, and not at all where it changes none.
- [x] `tests/every-change-has-a-place.test.ts` holds every act Main alone takes to it: one that leaves a finished change leaves its event, so a new act can’t miss it.
- [x] An act that is refused, or a change still open, raises none.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed.** `tests/changes-announced.test.ts` has both faults, and a third of the same kind: an import finishes the open edits that hold the dictionary, whoever’s, and nothing said so. A host would then have been refused the import itself. `tests/every-change-has-a-place.test.ts` now compares, after each of its tests, the finished edits with the events, so it holds every act there. That found a fourth: a member type changed in Main was finished by a change nobody made.

**The import.** `writingDictionary` (`packages/server/src/dictionary-transfer.ts`) tells `finished` of each change that a write recorded alone has finished, in its transaction: the edits it closed, then its own, a millisecond apart as the outbox sends by time. `announceFinished` (`content-events.ts`) raises the event as the change’s author. The back office’s import and `crombolo dictionary import` both do it.

**The folder.** `createElementEventSink` no longer passes over one with nothing in it. Its change carries nothing: a site that takes it records it, and changes nothing (`tests/content-locked.test.ts`).

**The change nobody made.** The site’s list of files had a member type’s file once an edit recorded it, but what the list is compared with is what a workspace copies, and no workspace copies a member type or a workflow. So opening a workspace recorded *Changed outside the back office* with the file removed, and that finished the person’s edit. `siteFilesNow` (`site-files.ts`) now reads those files by themselves.

**Runs,** 2026-12-29: `tests/changes-announced.test.ts`, `tests/every-change-has-a-place.test.ts`, `tests/content-locked.test.ts` and `tests/dictionary-changes-cli.test.ts`, on SQLite and Postgres.

**An open edit closed without anybody finishing it.** It is closed when its ten minutes have passed at the person's next edit, or when another change takes a file or page it holds. Chosen, 2026-12-29, unless the maintainer says otherwise: it is announced where it holds files or dictionary words, as those are what a host is refused for later.
One that holds only pages, media or Library items saved as drafts is not. The failing tests are the last group in `tests/changes-announced.test.ts`.

`#closeUnfinished` (`packages/data/src/repositories/changes.ts`) closes such an edit and raises the event in one transaction, as its author's, so whatever closes one does this. The import no longer looks for the edits it closes itself. Two raise none: an edit whose files are all back as they were, and one closed by its own undo, as an undo raises no event either and the site it would be passed to would keep what was undone.
`By` is `person`, as an edit doesn't keep which tool made it.
