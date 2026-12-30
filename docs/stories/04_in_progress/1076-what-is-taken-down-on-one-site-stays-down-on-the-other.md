# 1076 — What is taken down on one site stays down on the other

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 1049

## Story

As an editor, I want a page I took down to stay down on every copy of the site, so that visitors don't read what I withdrew.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **One language taken down** goes live again on the other site with the next change to the page.
- **A take-down undone, and that undo undone:** the page stays public there. Only a note says so.
- **A publish undone:** the same.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A change to a page never brings back a language that is down on the site it came from and that the change doesn't bring back.
- [x] An undo that takes something down takes it down on the other site.
- [x] `793` holds: what is down on the other site alone stays down.
- [x] Each sequence kept for these passes and is off the list, and stays as a test.
- [x] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [x] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## What the tests showed

`tests/change-same-live.test.ts`, on SQLite, before the fix: five of its six tests failed, and the five kept sequences. The sixth is `793`, which held. Two causes:

- **`publishes` named what the version published, not what the change did.** A page's rule, its place or a take-down makes no version, so the change was sent with the languages of the last publish, one taken down since among them.
- **What was live before was read only for a change that published.** An undo that took a page down was sent as *not live, before or after*, which `793` leaves alone. One that put an earlier version live was sent with its draft, as an edit nobody had published.

## Implementation

- **`standingAfter`** (`transfer-runs.ts`) reads how the next change found each page, which is how this one left it; with none since, it is as it is now. `liveOf` (`change-transfer.ts`) compares that with what the change found (`servedBefore`, 594), language by language: a different version is live, or none is.
- **Where something went live,** `before` and `after` are the page as it was live, each language at its own version, and what languages share as last published. This also mends some of `1075`, whose own tests are with it.
- **An undo's draft** goes as `draftAfter`. A workspace holds no draft beside what it makes live, so it is kept with the staged change (`StagedChange.drafts`) and written by the publish, in the same transaction and change. No migration. A language deleted meanwhile is taken out of it, as of the rest.
- **A change with an older version's bundle** has neither, and is taken as before: a test takes an undo without them, and gets what is live alone.
- **Changes made before the upgrade** are sent right too, as nothing new is recorded.
