# 1121 — At the upgrade each person’s drafts in Main move into a workspace of their own

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1114

## Story

As an editor, I want the work I had saved and not published to be waiting for me after the upgrade, so that nothing I wrote is lost and none of it goes live unasked.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

Design board, approved by the maintainer 2026-12-30: <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>, artboard 12.

**Decided by the maintainer, 2026-12-30:** at the upgrade each person's drafts move into a workspace of their own. Each person publishes theirs, goes on in it or discards it.

A draft here is a newer version saved over a live page, or over any other item that has one. A page that is not live, never published or taken down, has one version and stays in Main as it is.

## Plan

**What is so today.** A draft is a language that is live and whose name, own values or shared values are newer than what it published: `#pendingIn` in `packages/data/src/repositories/documents.ts` answers it, and tells it from a language that is only *behind*. Library items have drafts too; media and blueprints have none. `content_version.user_id` stays when a person is deleted, pointing at nobody. The audit log keeps the name.

**A migration can't move them.** A workspace needs the copy of the site's types taken as it opens (`openWorkspaceFor`, `packages/server/src/content-operations.ts`), which only the server package can make, and a migration run years later would call code that has moved on. So the migration only makes room, and the move is a step after it.

1. **Migration 184,** `release: '0.118.0'`, `expand`: a nullable `workspace.moved_from_main`, saying whose the work was, whether drafts or a time (`1122`), and who has been told.
2. **`settleMain`,** `packages/server/src/main-settled.ts`: for each item with a draft, in a transaction of its own under the content lock, looked at again inside:
   - read the draft; write a version in Main with what is live, in the languages that are live, dated as the live one was, and point `published_event_id` at it. No check of the page, no webhook, no redirect: nothing live changes. Main's history keeps the earlier saves.
   - save the draft into the person's workspace, found by `moved_from_main` or opened: *Priya Nair's drafts, 5 Jan 2027*, with a free name (`1114`).
   - an open workspace that began from that draft (`workspace_document.base_event_id`) is moved onto the new version. One scheduled or approved that had agreed to publish the draft (`go_live_accepted`, or the request's) takes the draft's values itself, and its `holds` is written again, so what was agreed still happens.
3. **When it runs:** at the end of `crombolo upgrade`; and on the jobs timer of any server that owns writes, until a run finds nothing, no older server is seen (`olderServers`) and the site has settled. Stopped partway, the next run goes on: each item is moved whole or not at all, and two servers can't move one twice.
4. **Who has it.** The last to save the whole item, though others wrote in it before. Someone deleted or disabled, an API client, or the site itself: one workspace of the administrator who has been there longest, shared with *Administrators*, named *Drafts of people who have left*, each item listing whose it was.
5. **Told once:** `GET` and `POST workspaces/moved`, and the message of artboard 12 at the next sign-in, naming each workspace with *Open*.
6. **`crombolo upgrade check`** and `--plan` say how many drafts and how many workspaces. There is no `--dry-run`.

**Tests,** the first failing first, on both databases: `tests/main-settled.test.ts` (one language of two, shared values, *behind*, a page down, the bin, a Library item, a field now required, two people, someone deleted, an open, an approved and a scheduled workspace over the draft, stopped after one item, two servers at once, three thousand drafts with the time it took); the migration's undo and lists (`tests/support/db.ts`, `migrations.test.ts`, `upgrade-from-release.test.ts` and the integration one); `954`'s site.

**What may break.** A server of 0.117.0 beside this one can save a draft in Main until it is replaced: the timer moves it afterwards. Content first brought in from an old file can hold a draft, so the seed calls `settleMain` too. A page's own request still open is refused by `upgrade check` already, to be settled on the release before.

**Order and size.** L, not M. After the free name of `1114`. `1122` puts its times into the same function, before the drafts. `1119` must not be released without it.

## Acceptance criteria

- [x] The upgrade moves every draft in Main into a workspace of whoever saved it last, one workspace for each person, named for what it is. The migration it needs has `release: '0.118.0'`, and is undone wherever the tests rewind one. (`main-settled.test.ts` and `main-settled-cli.test.ts`; the rewinds in `tests/support/db.ts` and 28 migration tests)
- [x] Stopped at any point and run again, or run by two servers at once, it moves each draft once and loses none. A draft an older server saves meanwhile is moved once that server is gone. (`main-settled.test.ts` (stopped after one, two at once, one that fails is undone whole) and `main-settled-told.test.ts` (waits for the older server))
- [x] A workspace that was open, approved or scheduled over a draft has no conflict because of the move, and one that had agreed to publish the draft still does. (`main-settled.test.ts`, one open, one approved and one scheduled, each published after)
- [x] After it Main holds no draft, on SQLite and Postgres, and what is live is what was live. (`main-settled.test.ts` on both. An item with a time to be published keeps its draft until `1122`)
- [x] Each item in such a workspace compares to Main as the draft did, in each language, and publishing the workspace gives what publishing the draft would have. (`main-settled.test.ts`, one language of two with a shared value, and a language never live)
- [x] The drafts of someone no longer on the site go into one workspace of an administrator's, which says whose they were. (`main-settled-told.test.ts`: `draftOf` in the workspace's changes)
- [x] A draft a time waits on goes with its time (`1122`), not here. (`main-settled.test.ts`: it is left in Main with its time, which `1122` moves)
- [x] A site with no drafts gets no workspace. (`main-settled.test.ts`)
- [x] Each person who had drafts is told once, as they next sign in, where they are, and can open the workspace from there. (`main-settled-told.test.ts` and `browser/drafts-moved.browser.ts`)
- [x] `crombolo upgrade check` says how many drafts move and into how many workspaces. (`main-settled-cli.test.ts`, with `--plan`)
- [x] The trial of an upgraded site (`954`) has drafts of two people and of one who left. (`scripts/lived-in-site.ts`; run from 0.116.0 on SQLite, with no fault)
- [x] No new `crombolo` command: `crombolo upgrade` does it, and `crombolo workspace list` shows them. No operation added, so nothing joins the pairs and sequences of `938`. *None was added; the list is checked in `main-settled-cli.test.ts`.*
- [x] Release notes, heading *Upgrading*, and the migration listed. *Done.*

## Implementation

The failing test (`tests/main-settled.test.ts`) could not load, as there was nothing to move a draft. Its first run against the move showed that a repository made with no schema state reads no values at all, so the comparisons before the commit had been of nothing: the move and the test now read at the
site's own state, and the test fails where an item has no values.

- **Room:** migration 184, `AddMovedFromMain` (`packages/data/src/schema/moved-from-main.ts`), adds `workspace.moved_from_main`: `{ what, who, whose, told }`.
- **The move:** `settleMain` (`packages/server/src/main-settled.ts`), over `packages/data/src/repositories/main-drafts.ts`, which reads a draft, writes what is live as Main's newest version, and saves the draft in a workspace. Each value live is written again for each state of the site's types it has a row for,
  so a server on an earlier one doesn't begin to serve the draft.
- **Held to what was:** before each item commits, what is live, the workspace's copy, each other workspace's conflicts and what one had agreed to publish are compared with what they were. One that differs undoes the item, which is left with its reason.
- **Run** by `crombolo upgrade`, also where nothing else is pending; by the jobs timer (`mainSettler`), which waits while `olderServers` has any and stops once a run finds nothing; and for a site's first content (`installBundleContent`, `serve.ts`).
- **Told:** `GET` and `POST workspaces/moved`, and `workspace-moved.js`. A workspace's changes have `draftOf`, shown beside where the item is.
- **Counted:** `draftsToMove`, in `upgrade check`, `--plan` and their JSON.

`docs/workspaces.md`, "Drafts moved at the upgrade".

**Chosen while building:**

- **A draft that says what is live** needs no workspace: Main is settled, and nobody is told.
- **Whose it is** is asked of the last save, not of a later publish of another language.
- **A second workspace** is opened for someone whose first already has the item, has been sent, scheduled or handed over, or has types of its own.
- **An item with a time to be published in Main** is left, draft and all. Until `1122` moves the times, such an item still has a draft in Main after the upgrade.
- **The site with no administrator yet** keeps the drafts of people who have left in Main until there is one: the timer goes on trying.
- **The message counts *items*** where a workspace holds more than pages, and *pages* as drawn otherwise.

**Time:** 3,000 drafts move in about 13 s on SQLite and 89 s on Postgres, one transaction each.
