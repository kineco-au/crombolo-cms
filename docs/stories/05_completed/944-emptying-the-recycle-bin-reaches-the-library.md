# 944 — Emptying the recycle bin reaches the Library

**Epic:** P — The command line · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who looks after a site, I want `crombolo recycle-bin empty` to empty the Library's bin too, so that the bin it says it emptied is empty.

## Context

Found while building `930`, 2026-12-27, and confirmed in the code. `recycle-bin list` and `restore` know pages, media and the Library; `empty` knows pages and
media (`BinKind` in `packages/server/src/content-commands/recycle-bin.ts`). With nothing else in the bin it answers *The recycle bin has nothing to
delete*, with the Library's items still there. The back office empties it, in the Library section.

**Decided** (2026-12-28): `empty` on its own takes in the Library, as `list` does, and what it deletes can be undone. The release notes say so for scripts that run it.

## Plan

1. **`library` as a kind** of `planEmptyBin` and `emptyBin`, asking for the right the back office's button asks for.
2. **The items chosen are deleted as one,** folders with what is below them, recorded as the back office's emptying is. That one empties everything, so
   `--older-than` needs a delete of chosen items.
3. **A hosted site that can't** is told apart by a capability, and is emptied of nothing unless `--content` or `--media` is named.

## Acceptance criteria

- [x] A test shows the fault first.
- [x] `crombolo recycle-bin empty --library` deletes the Library's items and folders in the bin for good, with `--older-than`, `--dry-run` and `--yes` as for the others.
- [x] Without a kind named it empties the Library's bin too, where whoever asks may, and never says that the bin is empty when it left something in it.
- [x] It asks for the same rights as the back office's button, and is recorded and undone as that is (`930`, `931`).
- [x] It works in a site's folder and with `--profile`. A site on an earlier release is left as it is, with why.
- [x] The command reference is generated again, with tests on SQLite and Postgres and release notes.

## Implementation

**The fault first:** `tests/library-bin-emptied-cli.test.ts`, 6 failed on SQLite. A plain `recycle-bin empty` answered with no items while a Library folder and item were in the bin.

- **`library` is a kind** of `planEmptyBin` and `emptyBin` (`packages/server/src/content-commands/recycle-bin.ts`), listed by what `recycle-bin list` reads, so both name the same things.
- **Deleted as one** by `deleteFromBin` of the Library's operations, which is the back office's emptying of only those keys: the same right, the same gate where a workflow covers the Library, the same entry in the audit log and webhook. As there, each item is kept in the change that put it in the bin, and undoing that brings it back.
- **Without a kind,** someone who may empty pages and media and not the Library's has those emptied, and is told that the Library's stays (`left` with `-o json`). Asked for alone, it is refused.
- **A hosted site** says `recycle-bin-empty-library`. One that doesn't is asked for nothing, unless `--content` or `--media` is given.

**Operations of `938`:** none is new. Deleting from the bin is there for the Library, and emptying it does the same to several at once.
