# 1063 — A block type in use isn't removed without a word

**Epic:** T — Types and templates · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 1026

## Story

As an editor, I want a block type my pages use to be kept, or its removal to say what it takes, so that part of a live page doesn't vanish.

## Context

Read in the code and seen in a test by the builder of `1041`, 2026-12-29: a sync removed a type whose block a binned page held.

Deleting a type in *Settings* asks for the items made of it and for the pages holding blocks of it (`itemsWithBlocksOf`, `packages/server/src/type-uses.ts`). A sync of the site's files (`packages/schema/src/sync.ts`) and a workspace's publish (`packages/server/src/workspace-schema.ts`) ask only for the items made of it (`itemsStaying`). So a type used only in blocks goes by those two with nothing said, while live pages hold blocks of it. The values are kept, and are there again once the type is back.

Removing only the type's file is an error already where a block editor still offers it (`packages/schema/src/validate.ts`). It goes through where the editor stops offering it in the same change, or did so before, which is how a block is normally retired.

**Decided by the maintainer, 2026-12-29: A.** A sync and a publish refuse it, naming the pages, as they do for a type with items of its own, and `--force-retire-types` forces a sync. All ways of removing a type then answer alike. Not chosen: B, going on and listing the pages in the publish and in `crombolo upgrade check`. A deployment that removes a block type still in use now stops until it is forced or the blocks are gone, and the release notes say so.

## Acceptance criteria

- [x] A test shows each fault first, committed failing: `tests/block-types-in-use.test.ts`.
- [x] The maintainer has chosen between A and B, and it is written here.
- [x] Tried first with a live page, by a sync and by a publish, on a site whose block editor no longer offers the type: below.
- [x] Blocks in Main, in what is published and in open workspaces are all counted, on pages and Library items, blocks inside blocks included. “counts what is live though its draft has none” and “counts an open workspace’s, a Library item’s and one inside another block”.
- [x] `crombolo upgrade check` says beforehand what a start would refuse, and a refused start names the command that forces it (`975`, `1062`). The check gives how many have blocks of it, a refused start their names and the command.
- [x] A sync, a workspace's publish and *Settings* answer as decided, naming the pages, with those a person may not open only counted.
- [x] A page in the recycle bin that holds such a block is treated as `1026` treats an item of a deleted type, or the docs say why not. It doesn't keep the type, as there. It isn't held in the bin until the type is back: why is below and in `docs/schema-as-code.md`.
- [x] The removal of a block type in use joins the pairs of 938 (`in blocks` in `tests/support/operation-type-pairs.ts`). The sequences have no types in them, by 938's own scope, so it isn't in those.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## What the failing tests showed

`tests/block-types-in-use.test.ts`, 2026-12-29, SQLite, on a site whose block editor no longer offers the type:

- **A sync** without the type's file was applied, with a live page holding a block of it, and with one whose draft had none while what is live had.
- **A workspace's publish** that deletes the type was answered 200, though a page had been given a block of it in Main since.
- **The page itself** is read, published again, and moved to the recycle bin and restored with the type gone: its value is the same each time. Where the editor offers other blocks, saving the page is refused until the block is taken off (“Going is not allowed at this spot”), whether or not the type is still there.
- **An uninstalled extension's types** wait until nothing uses them, and go in one sync. Once a sync refuses a type that blocks use, one such type kept all the others (seen when the rest was built, and committed failing on its own).

## Implementation

`itemsUsing` (`packages/data/src/repositories/type-uses.ts`) answers what uses a type, in one place for all who ask: the items made of it, those with blocks of it, and those in the recycle bin of each sort. It leaves out a field that goes in the same change and old versions.

What each way of taking a type away does with blocks in use:

| Way | Blocks in use |
| --- | --- |
| A sync, a start, a change from another site | Refused, naming the pages. `--force-retire-types` goes ahead |
| *Settings* | Refused, naming the pages, as before |
| `types remove` | Refused. `--retire` goes ahead, as for a type with items |
| A workspace's publish | Refused, naming the pages. Asked once its pages are written, so a workspace that takes the blocks off as well goes live |
| Undo in the list of changes | Refused, naming the pages. Asked once the pages are back |
| Replacing a whole site, and undoing that | Goes ahead, as for a type with items |
| Undoing an install, so uninstalling an extension with its content | Goes ahead, as for a type with items |
| Uninstalling an extension on its own | Its type stays until no page has blocks of it. The others go |

Wherever it goes ahead, the blocks' values are kept, and are shown again once the type is back.

**A page in the recycle bin** with such a block doesn't keep the type, and `upgrade check` and the publish say how many have one. It can be restored while the type is gone, unlike an item made of the type. Until 0.117.0 these types went without a word, so sites have live pages with such blocks today. If the bin held them, one binned by mistake couldn't come back, nor its deletion be undone, until a developer put the type back, though the page itself works without it.
