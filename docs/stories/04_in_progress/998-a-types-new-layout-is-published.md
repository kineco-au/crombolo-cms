# 998 — A type’s new layout is published

**Epic:** T — Types and templates · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone arranging a type in a workspace, I want the new order and tabs to go live with it, so that I don’t arrange it twice.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Reproduced 2026-12-29.

Each type file that differs from Main’s is merged as a type, though Main never changed it (`mergeOf` in `packages/server/src/workspace-schema.ts`). That merge starts from Main’s type and lays over it what the workspace changed, and never compares where a field is (`mergeTypeModels` in `type-file-merge.ts`). The order of fields, a field moved to
another tab or group, tabs and groups renamed, reordered or added empty, and comments edited in the file are dropped. The publish says that it worked and the workspace closes. *Update from Main* and the next command-line edit of the type lose them too. `936` did this for compositions and allowed types.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Where Main’s file is as the workspace found it, the workspace’s file is published as it is, to the letter.
- [x] Where both changed the type, a layout only one side changed is kept, and one both changed differently is a conflict.
- [x] The same for *Update from Main*, command-line edits, and staging to another site, for page, media, member and block types.
- [x] A publish that leaves out anything the workspace changed says so.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **What the tests showed.** `tests/type-layout-published.test.ts`, committed failing: all 15 failed on SQLite. A page, block and media type and a composition were each published without their new order, tabs and
  comments; *Update from Main* dropped the same, and so did a type staged to another site.
- **One side’s change is that side’s file.** `mergeOf` in `packages/server/src/workspace-schema.ts` merges a type only where both the workspace and Main changed its file. Otherwise the changed file is taken to the letter.
- **Both changed it.** `packages/server/src/type-layout.ts` compares the three layouts: a tab or group is matched by its alias, its name, then the fields it holds, so one renamed is still the same one. `mergeTypeModels`
  takes each field’s place, the order and the names from the side that changed them, and says where both did.
- **Comments.** `mergeTypeDefinition` in `definition-merge.ts` uses the merge by lines where it says the same type, which keeps the comments of both, and else the file that loses fewest. Comments that can’t all be kept are a
  conflict, not dropped.
- **Nothing left out in silence.** What can’t be kept from both sides is a conflict on the file, which is answered before it is published. Two types made with one key on both sides whose settings differ are one too.
- **Member types** are Main’s alone (540): a workspace never holds a change to one, so there is none to merge.
- **The pairs of 938.** The ones that waited for this story are off the list. In a type moved in the workspace while its fields were changed in Main, there is now a question to answer. The harness answers with the workspace’s
  file, so it now expects that file’s fields there, and not Main’s (`tests/support/operation-type-pairs.ts`).
- **Left for 996:** a type’s file moved to another folder in Main.
- **Runs.** On SQLite, the story’s own tests, every pair of operations (2,974 tests) and six integration files (65). On Postgres, the story’s own tests with those round them (277) and the pairs of types (670). All pass.
