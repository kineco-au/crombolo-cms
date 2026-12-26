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

- [ ] A test shows each first, for pages, media and Library items.
- [ ] An item changed in the workspace and since moved to Main's recycle bin, by itself or with what is above it, is asked about by name, and the publish goes ahead once it is accepted.
- [ ] A deletion, and a move to the recycle bin, says how many items go with it, at every level, before it is accepted. Something added below in Main since is counted, and what was accepted is asked
      again if the number has grown.
- [ ] An item the person may not open is counted and not named (`893`).
- [ ] The back office, the API and `crombolo workspace publish` say the same. No new command.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
