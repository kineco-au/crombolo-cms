# 972 — A type others are built from can’t be deleted from under them

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who looks after types, I want a type that others use to be refused when I delete it, so that text doesn’t go from every page.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

In Main’s Settings, deleting a type is refused only if items are made of it (`remove` in `packages/server/src/adapters/content.ts`, `contentCount`). A composition has none of its own, so it is deleted, and with it every value of its fields on every page, live and in history. Undoing it brings the file back and
not the text. Types that use it still import its file. `crombolo types remove` refuses it.

The same gap lets a block type go that pages’ blocks still use, and lets another type take the name of a deleted one whose blocks are in use (`#freeAlias` in `packages/data/src/repositories/content-types.ts`).

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Deleting a type another is composed of, or whose items are in blocks, is refused, naming what uses it, for page, media, member and block types.
- [x] The back office, the management API and the command line give the same answer from the same check.
- [x] Its name isn’t taken by another while blocks use it.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the tests showed** (`tests/type-in-use.test.ts`, before the fix). Deleting a type others are composed of answered 200 for page, block, media and member types, and so did a block type a page has blocks of, in the draft or only in the
published version. One kept by the files alone lost its name to a page type, which deleted it. Two things the reading didn't have: deleting a type allowed beneath another, or offered by a block list, left files importing one that
is gone, and from then on no workspace of the site could be saved. So those are refused too, as `crombolo types remove` already did.

**One check.** `typeUses` (`packages/server/src/type-uses.ts`) starts from the command line's own `usesOf`, over the definitions the site or the workspace has, and adds open workspaces' types composed of Main's, the items made of it, and the
items with a block of it (`packages/data/src/repositories/type-uses.ts`). `usesSaid` puts it in words, `usesTold` for one person. `DELETE` of any kind of type and `crombolo types remove` ask both. The port's `remove` takes who asks.

**Choices.**
- An open workspace's own type that only allows Main's beneath it, or a block list there that offers it, doesn't refuse Main's delete: no text goes, and that workspace's publish is refused saying what is missing, as before.
- A block in an old version alone doesn't refuse a delete: nobody can take it out of history, so the type could never go. It does keep the name from another kind of type, as a purge keeps the type for it.
- What someone may not open is only said to be there, without the count other refusals give.
- A sync, a deploy and a publish go by the items made of a type, as before. They retire a type and lose nothing, and refusing them for blocks would stop deploys that pass today.
- With `--to`, the hosted site refuses a block type items have blocks of and says how many.
