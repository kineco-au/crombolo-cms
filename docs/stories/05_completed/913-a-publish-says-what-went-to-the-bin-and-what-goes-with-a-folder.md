# 913 — A publish says what is in the bin and what goes with a folder

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** 895

## Story

As someone publishing a workspace, I want to be told when an item I changed is in Main's recycle bin, and how much a deletion takes with it, so that I don't find out afterwards.

## Context

Reported by people who host Crombolo, 2026-12-26, on 0.115.0 with SQLite and `mainWorkspaceOnly: true`. The maintainer asked for every bug found to be fixed in 0.116.0.

1. Workspace V edits a page, workspace R moves it to the recycle bin and is published, and V is published with nothing accepted: 200, and nothing said. The page stays in the bin holding V's edit as
   a draft. A page deleted for good is refused by name.
2. A media folder deleted in a workspace is asked about by its own name alone. Accepted, everything in it is deleted for good too. Tried with media; pages and Library items not yet.

**Decided** (2026-12-26): the first is asked and accepted by name, as a value on a removed field is: the edit is kept with the page in the bin.

## Acceptance criteria

- [x] A test shows each first, for pages, media and Library items.
- [x] An item changed in the workspace and since moved to Main's recycle bin, by itself or with what is above it, is asked about by name, and the publish goes ahead once it is accepted.
- [x] A deletion, and a move to the recycle bin, says how many items go with it, at every level, before it is accepted. Something added below in Main since is counted, and what was accepted is asked
      again if the number has grown.
- [x] An item the person may not open is counted and not named (`893`).
- [x] The back office, the API and `crombolo workspace publish` say the same. No new command.
- [x] The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

`tests/publish-says-what-goes.test.ts` failed 12 of 13 before the change, for pages, media and Library items; the one that passed says when nothing is asked.

1. **In the bin.** `changedInBin` (`workspace-merge.ts`) finds each item in Main's bin the workspace takes something to, and neither moves out nor deletes.
   It is a finding, `in-recycle-bin`, so a request, a publish at a time and the command line ask it as they ask the others.
2. **What goes with it.** `goesWith` (`packages/data/src/repositories/goes-with.ts`) walks the tree below each deletion as it will be once published: the
   workspace's moves out are left, its moves in and new items go. The numbers are the finding's `counts`, agreed to as a removed field's are (`842`).
3. **Asked again.** `toAccept` has `accept`, the id with the numbers. The back office sends it, when publishing, sending for approval and publishing without approval, and
   unticks what has grown. An id or a kind alone still accepts whatever goes, as
   for every other loss, so scripts go on working.
4. **Several at once.** One published before another can bin what the other changed, or add below what it deletes; each is asked again after the ones before it.
5. **Who is told.** Whoever is in the workspace is told what it changed or deletes, as `893` settled; what goes along is counted. `toAccept` named deleted items to someone only
   looking at the workspace: now *An item you may not open*.

A Library folder has no part in this: nothing is below a Library item. No migration.
