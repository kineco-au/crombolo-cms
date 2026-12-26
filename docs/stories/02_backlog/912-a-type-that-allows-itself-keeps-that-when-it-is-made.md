# 912 — A type that allows itself keeps that when it is made

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.116.0
**Depends on:** 906

## Story

As someone making a type, I want what I said may go under it to be kept, so that a tree of the same kind of page works from the start.

## Context

Reported by people who host Crombolo, 2026-12-26, on 0.115.0 with SQLite and `mainWorkspaceOnly: true`. The maintainer asked for every bug found to be fixed in 0.116.0.

1. A page type made in a workspace with itself among the types allowed under it answers 201 and is read back with none. A second save of the same list keeps it. Nothing says it was dropped.
   From reading, a type is stored before the types it allows are looked up, and one not found is passed over.
2. In that workspace a page of the type could then be made under a page that doesn't allow it (201). Only the publish refused it.

To settle first: whether 2 is so for any type in a workspace, or only for one made there, and what Umbraco answers to each.

## Acceptance criteria

- [ ] A test shows each first, in Main and in a workspace, for page, media and element types.
- [ ] A type made with itself among those it allows keeps it, in the back office, over the API and from the command line.
- [ ] A type named there that does not exist is refused by its key and nothing is made, or the story says what Umbraco does and why this differs.
- [ ] An item is made, moved or copied under a parent in a workspace only where the workspace's types allow it, with the answer Main gives.
- [ ] No new command. The docs say so, with tests on SQLite and Postgres and release notes.
