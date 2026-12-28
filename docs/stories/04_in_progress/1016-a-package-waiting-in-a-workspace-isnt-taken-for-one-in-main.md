# 1016 — A package waiting in a workspace isn’t taken for one in Main

**Epic:** K — Moving content · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As a developer, I want to import a package straight to Main while it waits in a workspace, so that “done” means it is there.

## Context

Found by the pairs of operations of `938`, 2026-12-29, on SQLite and Postgres. Its pairs are on the waiting list in `tests/support/operation-pairs-waiting.ts` and come off it with the fix.

The check finds the item the workspace made (`packages/transfer/src/check.ts`, about 745). Pages are refused as already here, without naming the workspace. **For media the import says it is done, and nothing is in Main.** The exact line needs confirming.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] The import goes to Main, or is refused naming the workspace the item waits in: never said to be done with nothing there.
- [ ] The same for pages, media and Library items, with `--profile`, and for two workspaces.
- [ ] Its pairs are off the waiting list of `938`, and pass.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
