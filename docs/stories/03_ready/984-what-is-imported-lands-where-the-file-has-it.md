# 984 — What is imported lands where the file has it

**Epic:** K — Moving content · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 947

## Story

As someone moving part of a site, I want pages to arrive where they belong, so that I don’t find them at the top level.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- **A parent that is here and not in the file,** or was skipped, isn’t looked up, so a new page is made at the top level (`packages/transfer/src/import.ts`). The place it should have had is remembered as brought, so later imports take the difference for a move made here.
- **A replace** follows the file’s places only where an earlier import recorded them (`check.ts`). On a copy made from a backup, pages stay where they are, unsaid.
- **Staged,** a new order of pages alone says that nothing changed (`samePage` in `packages/server/src/change-transfer.ts`), and a page in the bin at the top level may be passed over unsaid (not settled by reading). `947` covers the order of media and Library items straight to Main.
- An item that can’t be found when reordering is dropped unsaid, and a new media item where its type isn’t allowed isn’t reported.
- **Staged under a media or Library folder,** an item lands at the top (`packages/server/src/change-transfer.ts`, about 3953, which looks up pages alone). Found by the pairs of `938`, 29 of them, which come off its waiting list with the fix.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A new item goes below its parent wherever that is here, and one with no parent anywhere is said before it is imported.
- [ ] One that an earlier release put at the top level this way goes to its place at the next import, unless somebody moved it since.
- [ ] After a replace, places and orders are the file’s, whatever was imported before.
- [ ] Staged and straight to Main give the same tree, order and bin, and name the same things.
- [ ] A file that changes only the order of what is there already changes it in a workspace too, for pages, media and Library items, here and with `--profile`. Staged again, an order made in the workspace since is kept or named, as other edits are.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
