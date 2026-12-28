# 989 — Reading an item by its id asks what opening it asks

**Epic:** I — Hardening · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who decides who sees what, I want every way of reading an item to ask the same, so that no side door shows it.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

**Security, medium.** Each needs a back-office sign-in, and all but the versions need the item’s id.

- **What is published:** `byKeyPublished` in `packages/data/src/repositories/documents.ts` doesn’t ask which kind the item is, so somebody with the Library alone reads any published page, members-only ones included, and the other way round. `versions` is the same.
- **History:** the routes in `packages/server/src/remote-undo.ts` ask for the site area alone, not pages or the Library. Every Library item’s versions can be read by running number, and one put back by somebody whose group may.
- **Values for each environment** of any page are given to anyone with the site area (`environment-values-api.ts`).
- **Smaller:** restoring to a chosen place doesn’t ask Create there, keeping a version asks only Read, and making a blueprint from a page doesn’t ask Read.
- **Smaller still:** taking times off a branch as a dry run names pages the person may not open, with their times (`unscheduleContent`). `media update --set` tells whether a hidden path exists. The plan for emptying the bin names pages without asking Read. A page held in a visit’s temporary store is drawn without asking who may see it
  (`scratchRender` in `server.ts`, not settled: it takes a site action that writes to such a page).

**Found while `988` was built,** by reading: the scaffold of a blueprint (`GetDocumentBlueprintByIdScaffold`) is answered to somebody whose start folder for blueprints doesn't hold it. It has no entry in `BLUEPRINT_RULES`.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Each of these asks the area, the start folder and the page’s permissions that opening the item in the back office asks, on both databases.
- [ ] One that may not be read is answered as one that isn’t there.
- [ ] A test goes through every route that takes an item’s id or a version’s, as somebody without the area, outside the start folder and without Read, so that a new route is covered or fails it.
- [ ] No refusal, plan or dry run names an item the person may not open: it is counted.
- [ ] A members-only page is never drawn for somebody who may not see it, from the temporary store or anywhere else.
- [ ] A blueprint outside somebody’s start folder is refused in its scaffold too, and a test fails for any route that takes an id and has no rule.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
