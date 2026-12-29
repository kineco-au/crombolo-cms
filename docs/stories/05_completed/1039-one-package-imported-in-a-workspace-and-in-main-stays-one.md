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

- [x] A test shows each fault first, committed failing.
- [x] An item that has lost its place can be kept at the top level, in the back office and with `crombolo`, and the publish then goes through.
- [x] A move an undo or a staging needs and can’t make stops it, or is said, and is never passed over.
- [x] Something imported on both sides is one item in the workspace and at the publish: what only one side changed is taken, and what both changed is asked about, its place included.
- [x] Deleted, binned, moved or sorted in the workspace after both have it, that is what the publish does, or it asks.
- [x] The same for pages, media, Library items and folders, and where the import in Main came first.
- [x] Its tests are off the waiting list of `938`, and pass, and five minutes of `bun run docker:test:sequences` find nothing more of its kind.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed** (`tests/imported-in-both.test.ts`: 22 of 28 failed; `tests/kept-at-the-top.test.ts`: all 10; one in `tests/change-transfer.test.ts`). Every fault above held. The page lost at the publish has its own tests: what the workspace made, or left, below an imported page
stayed below the workspace's own copy of it, and the publish deletes that copy once Main has the item. It was in no list from then on. The kept sequences are *made in what is imported in both* and *imported in both, and what is below it deleted in Main*.

**One cause.** A key is unique in Main and within each workspace (`436`), so the two copies were two nodes, and only the publish put them together, by their values. Everything else (what is deleted, binned, sorted, where it is) read one or the other.

**They become one when Main gains the item**, in the same transaction, whichever way it does: `settleTwins`, `packages/data/src/repositories/workspace-twins.ts`, called by what makes an item in Main, by the import and by a publish. The workspace's copy becomes its change of Main's item, with its versions, comments, times and what is below it.
A field the two had otherwise is asked about, as neither came of the other; so is the place, and an item Main has binned since. Where the import in Main came first, the workspace already changed Main's item, and does so still.

- Chosen over putting them together at the publish alone: each list, order and undo in the workspace would have needed its own rule for two nodes under one key.
- Copies of another kind or type stay apart, and are refused at the publish as before.
- Copies that met before this release stay two until the publish, which now puts what is in the workspace's into Main's first.

**Kept at the top level:** a move there of an item that has lost its place is no longer taken for no change, in the back office's *Move to…* and in `crombolo content move`, `media move` and the API. The conflict says so: *Move it to the top level to keep it there.*

**Refused moves:** an undo in Main or in a workspace is refused, 409, naming the page, and nothing is written; a change from another site is staged with *"X" could not be moved here.* on that page. An item can no longer be put back inside what is inside it.
That took `1023`'s *moved into what is binned, then what it was in binned* off the waiting list: it is refused where it said that it was done.

**Operations** (`938`): no operation is added. The sequences know now that an item both made is one.
