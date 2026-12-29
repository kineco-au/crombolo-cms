# 1018 — An undo leaves nothing out unsaid

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.117.0
**Depends on:** 956, 957

## Story

As an editor or developer, I want an undo to put back all of a change or say what it leaves, so that I don’t find out later.

## Context

Found by reading while `955`, `956` and `957` were built, 2026-12-29, and by the reading of `942`. Not yet reproduced.

- **`crombolo site revert`** doesn’t move back a page the import moved.
- **`crombolo revert --to-workspace`** leaves out Library items, media, deletions, moves, orders and access rules, unsaid (`reopen` in `packages/server/src/changes-api.ts`).
- **What an import remembers** goes one step back only (`content_applied`): with two of three imports undone, the next has nothing to compare with.
- **Two open edits to files** can still block each other, as only an edit that already holds the file is closed (`#closeOthersOn` in `packages/data/src/repositories/changes.ts`).
- **A page made and binned in one open edit** comes back when that edit is undone (`removedBy`, the same file).
- **A version made in a workspace** is listed there and can’t be shown or kept (`pageVersion` in `packages/server/src/undo.ts`).
- `docs/changes.md`, “Reverting”, names a command that isn’t there, `crombolo content revert`.

**Found while `1011` was built, 2026-12-29,** by reading, not reproduced: Main has an item in the bin, and a workspace moves it into a page that the same publish deletes. Undoing that publish may bring the item back as a draft at the top level instead of in the bin.

**Seen while `1013` was built, 2026-12-29:** a change that made a blueprint is undone, then that undo is undone. It is refused, *Something it changed was changed again since*, as the deletion of the blueprint isn't kept (`packages/transfer/src/revert.ts`, about 1300).

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Each of these is put back whole, or named in the preview and the answer as left, from the back office and the command line.
- [x] Opened in a workspace, a change brings each kind of thing it changed, or says which it can’t.
- [x] Any number of imports are undone, newest first, and the next import’s check acts as if they had not been made.
- [x] A version listed can be shown and kept.
- [x] An item that was in the bin before a publish is in the bin again once it is undone, whatever the publish did with it.
- [x] A blueprint an undo deleted comes back when that undo is undone.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

`tests/undo-leaves-nothing-out.test.ts` and its `-cli`. All failed first but two, which passed when they were written: `site revert` moving a page back, and the blueprint an undo deleted.

- **Reopened:** story `958`.
- **What an import remembers:** an import that writes over a record which had itself written over one keeps the whole of it in its change (`imported/<key>`, class `over`), so each undo has the one before it. No migration. Of imports made before 0.117.0 one step is kept, as before.
- **Two open edits to files:** an edit closes when another has taken the file since it began, as it did for a page (`#takenSince`, `changes.ts`).
- **Made and binned in one edit:** its undo leaves the page in the bin, with what was made below it. One deleted for good still comes back, as that is the only way to it.
- **A workspace’s version** is shown, compared and kept: `pageVersion` takes the workspace, and `content history show`, `compare` and `keep` take `--workspace`.
- **From the bin, deleted by a publish:** it goes back to the bin. An undo in a workspace says it is left, as a workspace doesn’t fill Main’s bin.

**Operations of `938`:** none is new.
