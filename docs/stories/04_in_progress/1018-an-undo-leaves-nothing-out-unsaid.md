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

- [ ] A test shows each fault first, committed failing.
- [ ] Each of these is put back whole, or named in the preview and the answer as left, from the back office and the command line.
- [ ] Opened in a workspace, a change brings each kind of thing it changed, or says which it can’t.
- [ ] Any number of imports are undone, newest first, and the next import’s check acts as if they had not been made.
- [ ] A version listed can be shown and kept.
- [ ] An item that was in the bin before a publish is in the bin again once it is undone, whatever the publish did with it.
- [ ] A blueprint an undo deleted comes back when that undo is undone.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
