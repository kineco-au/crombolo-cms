# 1008 — A type deleted or moved goes whole

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1005

## Story

As someone who tidies types, I want a type’s deletion or move done whole or not at all, so that a disk that is full or closed leaves nothing half gone.

## Context

Found by reading while `1005` was built, 2026-12-28.

`1005` keeps a save’s row, folder, version and file together (`savedWhole` in `packages/server/src/adapters/schema-files.ts`). Deleting a type, and moving a type or a folder, still change the database first and the files after (`remove` and `move` in `packages/server/src/adapters/content.ts`). Where a file can’t be written, the two differ, and the next sync goes by the files.

Found by reading while `1007` was built, 2026-12-29: moving a type, or renaming or moving a folder of them, through the Management API writes the definitions where they now go (`rewriteAll`) and leaves
their templates in the old folder. `docs/schema-as-code.md` says a type moved takes its template.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Deleting and moving a type of any kind, a data type or a folder of them, in Main and in a workspace, is kept whole or not at all when a file can’t be written or the schema store fails, and says why.
- [x] Its template and what goes with it follow the same rule.
- [x] A type moved, or in a folder renamed or moved, through the Management API takes its template with it, as it does in Settings.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **What the tests showed.** `tests/type-moved-whole.test.ts`, committed failing: all 26 failed on SQLite. Each deletion and move, of every kind, in Main and a workspace, through the Management API and in Settings, kept half of itself when the store or a file failed. The template stayed in the old folder. A move in Settings also left content files importing the old place.
- **One way for all** (`arranging` in `packages/server/src/adapters/content.ts`, `inTurn` in `type-tree.ts`): both run in `1005`’s `savedWhole`, which now also puts back folders renamed, made or taken away, and files that aren’t text.
- **Put back on a full disk:** what is new is deleted first, what did not change is not written again, and one file that can’t go back doesn’t keep the others from it.
- **Moved** (`toFolders` in `schema-files.ts`): the folder with everything in it, then each type not where the database has it, its template with it. Settings and the Management API share `file-moves.ts`, so imports follow the same way, now in `content/` too.
- **Says why:** a disk or store failure is a 500 whose detail says nothing was changed and what to look at, and the log has the error itself. A save that fails says the same.
- **A deleted type’s template stays,** as it did: it is someone’s code, and the story asks for nothing to be taken away.
- **Not shown by a test:** a file on disk that can’t be deleted, as the tests run as root. A deletion is tested with the store failing, and in a workspace with its file’s write failing, which go back the same way.
- **Runs.** On SQLite, the story’s own tests, every pair of operations (2,974 tests) and six integration files (65). On Postgres, the story’s own tests with those round them (277) and the pairs of types (670). All pass.
