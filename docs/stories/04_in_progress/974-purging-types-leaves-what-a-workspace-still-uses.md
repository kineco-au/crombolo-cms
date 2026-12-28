# 974 — Purging types leaves what a workspace still uses

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone working in a workspace, I want a field I still have to keep its text, so that a clean-up in Main doesn’t empty it.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

`crombolo types purge` deletes each field Main has removed, with every value (`purgeRetired` in `packages/data/src/repositories/content-types.ts`). A workspace whose own copy of the type still has the field reads and writes those same rows. Whole types and data types are kept when a workspace uses them; fields
weren’t thought of.

Turning off *varies by environment* in Main also deletes workspaces’ values for environments.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Purge keeps a field an open workspace still has, and names it with the workspace.
- [x] It goes at the next purge after that workspace is closed.
- [x] A setting changed on Main’s type deletes no value of a workspace’s.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the tests showed** (`tests/purge-keeps-workspaces.test.ts`, `tests/environment-values.test.ts`, before the fix). A field removed in Main and still on a workspace's own copy of the type was purged, and its text went from the workspace, on pages it had written
and pages it had not touched. *Varies by environment* turned off in Main deleted the values two open workspaces had set for *production*. The reading didn't have the worse of it: in a workspace with its own copy of the type the whole field then read
empty, its shared text included, since a copy that varies otherwise than Main's was read apart from it.

**The purge.** `purgeRetired` passes over a property that a live property of an open workspace's live copy stands for (`origin_key`). `retiredInWorkspaces` lists those with the workspaces' names, asked by `crombolo types purge` after it: a line each, and `kept` in its
JSON. All the field's values stay, Main's too, since a page the workspace has not touched reads Main's. A workspace with no copy of the type has Main's, so without the field, and keeps nothing.

**The setting.** Turning it off deletes only rows of Main's. A copy's field reads and writes Main's values whenever both are stored alike, however each varies (`#readPropertyTypes` in `packages/data/src/repositories/documents.ts`); one an earlier release
gave values of its own keeps to them. A field that doesn't vary by environment shows no environment's values. A workspace that reads Main's type keeps its rows without showing them, and its publish doesn't bring them to Main.
