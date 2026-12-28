# 1008 — A type deleted or moved goes whole

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1005

## Story

As someone who tidies types, I want a type’s deletion or move done whole or not at all, so that a disk that is full or closed leaves nothing half gone.

## Context

Found by reading while `1005` was built, 2026-12-28. Not yet reproduced.

`1005` keeps a save’s row, folder, version and file together (`savedWhole` in `packages/server/src/adapters/schema-files.ts`). Deleting a type, and moving a type or a folder, still change the database first and the files after (`remove` and `move` in `packages/server/src/adapters/content.ts`). Where a file can’t be written, the two differ, and the next sync goes by the files.

Found by reading while `1007` was built, 2026-12-29: moving a type, or renaming or moving a folder of them, through the Management API writes the definitions where they now go (`rewriteAll`) and seems to leave
their templates in the old folder. `docs/schema-as-code.md` says a type moved takes its template.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Deleting and moving a type of any kind, a data type or a folder of them, in Main and in a workspace, is kept whole or not at all when a file can’t be written or the schema store fails, and says why.
- [ ] Its template and what goes with it follow the same rule.
- [ ] A type moved, or in a folder renamed or moved, through the Management API takes its template with it, as it does in Settings.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
