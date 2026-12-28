# 998 — A type’s new layout is published

**Epic:** T — Types and templates · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone arranging a type in a workspace, I want the new order and tabs to go live with it, so that I don’t arrange it twice.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

Each type file that differs from Main’s is merged as a type, though Main never changed it (`mergeOf` in `packages/server/src/workspace-schema.ts`). That merge starts from Main’s type and lays over it what the workspace changed, and never compares where a field is (`mergeTypeModels` in `type-file-merge.ts`). The order of fields, a field moved to
another tab or group, tabs and groups renamed, reordered or added empty, and comments edited in the file are dropped. The publish says that it worked and the workspace closes. *Update from Main* and the next command-line edit of the type lose them too. `936` did this for compositions and allowed types.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Where Main’s file is as the workspace found it, the workspace’s file is published as it is, to the letter.
- [ ] Where both changed the type, a layout only one side changed is kept, and one both changed differently is a conflict.
- [ ] The same for *Update from Main*, command-line edits, and staging to another site, for page, media, member and block types.
- [ ] A publish that leaves out anything the workspace changed says so.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
