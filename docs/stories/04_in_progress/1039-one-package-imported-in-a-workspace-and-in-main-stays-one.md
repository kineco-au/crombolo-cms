# 1039 — One package imported in a workspace and in Main stays one

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 1016, 1021

## Story

As a developer, I want a package that is imported both in a workspace and in Main to be the same items, so that publishing the workspace loses none of them.

## Context

Found by the random sequences of `938` while `1021` was built, 2026-12-29, on SQLite. The first is the worst and was seen once: it has no kept test yet. The others are named tests in `tests/support/operation-sequences-kept.ts`, on the waiting list.

Since `1016` a package that waits in a workspace can be imported in Main too. Both have the same keys, and the publish doesn’t treat them as one item changed on both sides:

- **Pages: import in the workspace, delete one of them there, import the same in Main.** The page the workspace imported is gone after the publish.
- **Import in both, delete it in the workspace:** Main’s copy still shows in the workspace.
- **Import in both, sort what is below it in the workspace:** refused.
- **Imported in different places:** the publish keeps Main’s place and asks nothing.
- **Imported in both, then binned in Main** (the Library): nothing is asked.
- **Imported in the workspace, while Main imports, changes, bins or deletes the same items:** the publish asks nothing. Five minutes of sequences for `1022` found most of these.

**Left by `1021`, 2026-12-29,** from reading the code:

- An item that has lost its place stands at the top level, and can’t be kept there: moving it to the top level changes nothing, so the mark stays and the publish is still refused (`stays` in `packages/content/src/operations.ts`, and media’s own).
- A refused move is passed over unsaid in `pageBack` (`packages/server/src/change-undo.ts`) and where a change from another site is staged (`packages/server/src/change-transfer.ts`).

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] An item that has lost its place can be kept at the top level, in the back office and with `crombolo`, and the publish then goes through.
- [ ] A move an undo or a staging needs and can’t make stops it, or is said, and is never passed over.
- [ ] Something imported on both sides is one item in the workspace and at the publish: what only one side changed is taken, and what both changed is asked about, its place included.
- [ ] Deleted, binned, moved or sorted in the workspace after both have it, that is what the publish does, or it asks.
- [ ] The same for pages, media, Library items and folders, and where the import in Main came first.
- [ ] Its tests are off the waiting list of `938`, and pass, and five minutes of `bun run docker:test:sequences` find nothing more of its kind.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
