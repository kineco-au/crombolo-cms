# 989 — Reading an item by its id asks what opening it asks

**Epic:** I — Hardening · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who decides who sees what, I want every way of reading an item to ask the same, so that no side door shows it.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Each was reproduced (see Implementation).

**Security, medium.** Each needs a back-office sign-in, and all but the versions need the item’s id.

- **What is published:** `byKeyPublished` in `packages/data/src/repositories/documents.ts` doesn’t ask which kind the item is, so somebody with the Library alone reads any published page, members-only ones included, and the other way round. `versions` is the same.
- **History:** the routes in `packages/server/src/remote-undo.ts` ask for the site area alone, not pages or the Library. Every Library item’s versions can be read by running number, and one put back by somebody whose group may.
- **Values for each environment** of any page are given to anyone with the site area (`environment-values-api.ts`).
- **Smaller:** restoring to a chosen place doesn’t ask Create there, keeping a version asks only Read, and making a blueprint from a page doesn’t ask Read.
- **Smaller still:** taking times off a branch as a dry run names pages the person may not open, with their times (`unscheduleContent`). `media update --set` tells whether a hidden path exists. The plan for emptying the bin names pages without asking Read. A page held in a visit’s temporary store is drawn without asking who may see it
  (`scratchRender` in `server.ts`, not settled: it takes a site action that writes to such a page).

**Found while `988` was built,** by reading: the scaffold of a blueprint (`GetDocumentBlueprintByIdScaffold`) is answered to somebody whose start folder for blueprints doesn't hold it. It has no entry in `BLUEPRINT_RULES`.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Each of these asks the area, the start folder and the page’s permissions that opening the item in the back office asks, on both databases.
- [x] One that may not be read is answered as one that isn’t there.
- [x] A test goes through every route that takes an item’s id or a version’s, as somebody without the area, outside the start folder and without Read, so that a new route is covered or fails it.
- [x] No refusal, plan or dry run names an item the person may not open: it is counted.
- [x] A members-only page is never drawn for somebody who may not see it, from the temporary store or anywhere else.
- [x] A blueprint outside somebody’s start folder is refused in its scaffold too, and a test fails for any route that takes an id and has no rule.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **Shown first.** `tests/ids-ask-what-opening-asks.test.ts` signs in as somebody without *Pages*, without *Media*, without the Library, outside the start folder and without *Read*, and asks every route that
  takes an id for an item each may not open. All of the faults above were there. `tests/closed-items-counted.test.ts` shows the smaller ones, each failing for its own fault. The unsettled one is settled: a
  members-only page changed in a visit was drawn to anyone in that visit (`tests/interceptable-scratch.test.ts`).
- **Found by the walk, and not by the reading:** a page's or Library item's activity log was answered for an item of another kind; `v1.1/document/{id}/validate` asked for no area; what covers a page
  (`covering`), a page's comments, its access and its place in a workspace's changes were told to somebody without *Pages*; the remote protocol's published pages and media asked only the site area
  or *Media* and the start folder; a media item outside the start folder was *forbidden* where a missing one was *not found*. A temporary order was drawn on a members-only cart page for anyone.
- **One rule.** What opening asks is `mayChangeAt(principal, kind, chain, ['read'])`, or `reachOf` for the commands. A page, media item or Library item is read by its kind in the repository
  (`byKeyPublished`, `versions`, `originalParent`), so no route has to ask it.
- **The routes** come from the contract and from the server's own tables (`pluginApiTables`, `remoteRoutes`), so a new one is walked, or is listed in the test with why it isn't. A reason that nothing needs any more fails too.
- **Blueprints.** Someone whose groups give a folder for blueprints reads and is offered those in it. Someone given none at all still starts pages from any: that is the built-in groups' case, and
  refusing it would take blueprints away from everyone who only makes pages.
- **A list leaves out** what may not be opened, as one that is missing: `element/batch` was refused whole.
- **Restoring to a chosen place** asks *Create* for a page. A Library item asks *Move* and media *Update*, as moving them does, and for either the recycle bin needs the whole tree.
- **The bin** keeps what the person may not open, and says how many (`hidden`). Clearing times is refused, with how many pages are in the way.
- **Left as they are,** each with its reason in the test: pickers, trees and addresses name what is in the site by id, as Umbraco's do ("What a person is told of").
- **No migration and no new command.** `docs/permissions.md`, "What reading an item by its id asks".
