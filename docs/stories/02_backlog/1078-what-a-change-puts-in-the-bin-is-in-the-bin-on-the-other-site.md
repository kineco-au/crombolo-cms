# 1078 — What a change puts in the bin is in the bin on the other site

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.119.0
**Depends on:** 1049, 1119, 1123, 1124

## Story

As an editor, I want what I deleted to be gone from every copy of the site, so that visitors can't still read it on one.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **Moved into a page that the same change bins or deletes:** it stays live at its old place on the other site, unsaid.
- **Put in order and binned by one change:** a server error (`stageOrder`).
- **A Library folder binned in Main** isn't carried, unsaid.
- **An undo that puts something back in the bin** isn't taken. (Mended by `1279` for a restore undone.)
- **Media binned by hand, deleted by a workspace, and that undone:** it comes out of the second's bin.
- **Deleted for good out of the first's bin, then what it was in is taken out:** it comes out with it on the second. By `430` it is in the bin there, and stays there.
- **Binned by itself out of what is in the bin, in a workspace taken while open:** it stays inside the other there.
- **Changed and binned by a workspace:** another name or file in the second's bin than in the first's. `1040` sends a deletion alone; what the bin then holds is to be the same, or the docs say why it isn't.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

**More that look like this, found 2026-12-30** by the seeds while `1075` to `1077` were built, which the patterns of this story don't yet match. Each is to pass here, or be shown to be another fault and given a story:

- `pages`: `another: bin Below`, `another: go live`, `one workspace: delete Below`, `one workspace: go live`, `Main: undo step 4` (seed 777384256).
- `media`: `Main: bin Above`, `another: delete Below`, `another: go live`, `Main: restore Above` (seed 777384282).
- `media`, taken while open: `one workspace: delete Deep`, `Main: bin Below`, `one workspace: go live`, `Main: move Below` (seed 777386565).
- `mixed`: `another: renameDanish Rare`, `one workspace: bin Rare`, `one workspace: renameDanish Rare`, `one workspace: go live`, `Main: restore Rare`. The name then conflicts (seed 314188027).

**Two more, found 2026-12-30** by five minutes of random sequences on SQLite with all of 0.117.0 merged, by the second site, sorted into no story yet. Each is to pass here, or be shown to be another fault and given a story:

- Seed 995635344: put in order in a workspace, what it is in binned in Main, and moved in the workspace.
- Seed 995637027: one page written in two workspaces, one of which bins the page above it.

**Found 2027-01-02** by the release check of 0.118.0, each kept under this story's number but for the one mended:

- **Mended:** what a workspace deleted for good out of the bin, and a revert put back there, came out of the bin on the other site (seed 508791608). A `create` row of a revert says `binned`, and staging leaves the item in the bin. Pages, media and Library items.
- A Library folder in a folder, both with nothing in them, gone after their days: neither is made again there as the deletion is reverted (seed 282608793). So is one emptied first, then binned with what it is in (seed 611024138).
- A Library folder that an import makes, in the bin there, stays there and is named (seeds 282609020 and 612020761), as `1293` has it. An item that the change makes comes out.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Until it is fixed the release notes of 0.117.0 say what is known.

## Plan

**Since `1150` to `1155`** (decided by the maintainer, 2026-12-30: the recycle bin is a list, not a place), nothing changes in a bin, and a restore is a published change. What is left here is the deletion as it is carried: moved into what goes, put in order and deleted, the Library folder, an undo that puts something back in the bin, and changed and deleted by one change. Media binned by hand, deleted out of a branch in the bin, and binned by itself out of one can’t be done any more: step 4 is for changes 0.117.0 recorded, and those sequences are kept as refusals. A restore as it is carried is `1153`, which comes after this. A Library folder kept with a change is made here or in `1151`, whichever is first.

**In the code today** (`packages/server/src/change-transfer.ts`, read and not run)

- **Moved into what the change takes away.** The publish drops the item's row and keeps it only among what went with its parent (`binnedIn`, `belowIn`). `exportChange` never reads those.
- **Put in order and binned.** `stageOrder` sorts beneath a parent the workspace already waits to bin. The error isn't caught.
- **A Library folder.** `exportChange` skips every row that isn't a page, media or Library item.
- **Undone, back into the bin** (seed 777384256 and the media case too). `placeOn` reads a move into the bin as a move to the top. A `create` row of an item that ends in the bin doesn't say `binned`.
- **Deleted out of the bin, or binned by itself in it** (seeds 777384282, 777386565). `delete` rows don't say `binned`, neither from `exportChange` nor `exportWorkspace`, so staging's branch for it isn't reached.
- **Changed and binned** (seed 314188027). Only the deletion is sent, so the second bin has the old name, and the restore then conflicts.

**What is changed, in order**

1. `stageInto` stages in three steps: all but deletions, parents first; then orders; then deletions. `stageSite` does so already.
2. `exportChange` adds a page for each item kept with a parent it wasn't in before: moved and `binned` where the parent was binned, deleted where that was deleted for good.
3. `placeOn` gives a move into the bin as a deletion. `binnedAfter` is asked for `create` and `unrecycle` rows too. An item in the bin there that the other site lacks is named, not made.
4. A `delete` says `binned` where the item had a parent in the bin.
5. The bundle names the Library folders the change binned or took out. They are kept with `stagedChanges` and done by the publish beside `fileInFolders`, with a row of their own so an undo has them. One with something else in it there stays, and is named (`1023`).
6. As decided below.

**Seen on 0.117.0** by people who host Crombolo, 2026-12-31, reproduced by them alone, and not run here: the case "changed and deleted by one change", with what follows from it.

1. A Library item named One is published. A workspace renames it Two, then moves it to the recycle bin, and is published. Its bundle's page is `{"action":"delete","before":{"name":"One"},"after":null}`: Two is nowhere in it.
2. Somebody restores it in Main. That change's page has before and after both `{"name":"Two"}`, `restored: true`, and `foundAs [{"name":"One"}]`.
3. The second site takes both, with no conflict, and has the item back as One where the first has Two.
4. A later workspace on the first renames it Three; the second site refuses it, "@name was changed here since".

They tried only a Library item's name. Pages, media and fields are to be covered. The decision below mends the first step; the restore bringing the item to its `after`, and not only to its place, is `1153`'s.

**Decided by the maintainer, 2026-12-30:** the second site's bin holds the item as it was last changed. The deletion also carries the state that was binned, laid over the item before it is binned. What the second site had in it before stays in the item's versions there. An item changed there since is asked about before the publish, as now.

**Tests.** The kept sequences, taken off the list, and the four seeds, each failing first (`operation-sequences-kept.ts`), and `tests/change-deletions-carried.test.ts` for the folder and the answer's names. Both databases, and between the two.

**What may break.** A 0.117.0 site ignores the new fields and does as now. A change recorded by 0.117.0 has all that is read here but the state in the bin. A workspace staged before the upgrade is published as it is. No migration.

**Shares** `stageInto` with `1079` and `1080`, which come after it, in that order; all before `1088` and `1090`. After `1119`, `1123` and `1124`: a restore's undo is then a publish, and the sequences have other steps.

**Size:** L. Step 5 stands alone and can be a story of its own (M), which `1082` needs too.

**Two more, found 2026-12-31** by random sequences on SQLite with the second site, on the code of `1159`. Neither is traced, and each is to pass here or be given a story:

- **Seed 652160248,** media: `another: change Picture`, `another: bin Picture`, `one workspace: bin Item`, `one workspace: go live`. The other site has the old name.
- **Seed 652161461,** pages: `one workspace: delete Deep`, `Main: bin Above`, `one workspace: go live`, `Main: restore Above`. *Deep* is there on the other site. `1150` mended what looks like the same for media.

**Two more, found 2026-12-31** while building `1148`, on SQLite with the second site, and there before it. Each is to pass here, or be given a story. The site has a conflict at the end of both:

- **Seed 416647280,** pages, taken while open: `one workspace: change Item`, `Main: change Item`, `Main: bin Above`.
- **Seed 416648028,** pages: `one workspace: unpublish Deep`, `Main: change Deep`, `one workspace: change Deep`.

**Two more, found 2026-12-31** from twenty minutes of random sequences on each database, on the code of `1098`. The code before `1098` does the same, so they were there. They are on the waiting list and not traced:

- **Seed 341277088,** media: `another: bin Item`, `one workspace: change Below`, `one workspace: bin Below`. The second's bin has the old name.
- **Seed 341271761,** media: `one workspace: delete Below`, `Main: bin Item`, `one workspace: go live`, `Main: restoreTo Item`. *Below* and *Deep* come out with it on the second site.

**A third, from the same runs, traced in `1082`.** Seed 341260014, pages: `Main: import Deep`, `Main: delete Deep`, `another: import Down`, `Main: undo step 2`. Main's undo puts back *Deep* alone, as a workspace has the imported pages by then. On the second site they were binned with *Deep*, and come out of the bin with it. It is on this story's list.

**From `1119` on,** the kept sequence *a restore undone* passes, and is off the waiting list, kept as a test. By reading, what mended it is `7b8e5c29a`, or `1a988fb0a`, which had an undo's publish give back all it had. It was not run commit by commit.

**Not here:** a folder that a change *makes*, an import's with nothing in it, is made by `1293`, on the site and on another that takes the change.

**Found by the last random run before 0.118.0, 2027-01-02** (`library` seed 625023781). A workspace bins Newer, Main bins Above, which its folder Item is in, the workspace is published and that reverted. Here Newer is back in Item in the recycle bin; on the other site it is in the bin by itself, as the change says that it is in the bin and not what it is in there. Nothing is lost and nothing is live. Restoring Above there doesn't bring it back. It waits as *binned by a workspace, its folder binned in Main first, and that undone*.

## Acceptance criteria

- [ ] An item changed and deleted by one change is in both bins as it was last changed, name, file and values, and a restore sent after it meets no conflict. What the second site had is among the item's versions there.
- [ ] A test shows each fault first, committed failing.
- [ ] An item changed and then binned by one workspace is in the second site's bin as it was binned, for a page, media and a Library item, a name and a field; restored on the first and taken by the second, it is the same on both, and a later change to it is taken.
- [ ] After any change is taken, what is in the bin on one site is in the bin on the other, by itself or within what it was binned with, except as `430` says.
- [ ] Nothing that is binned or deleted on the first site is live on the second without the answer naming it.
- [ ] Each sequence kept for these passes and is off the list, and stays as a test.
- [ ] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [ ] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
- [ ] The four sequences found on 2026-12-30, in the context above, pass with the second site or are each in a story of their own.

None is ticked by step 5 alone: each is of all the steps. Step 5 is built, as below.

## Implementation

**Step 5, the Library folders,** was built with `1082`, which needed it. The other steps are still to do.

**What failed first** (SQLite): the seven tests of `tests/change-deletions-carried.test.ts` as it began, five new sequences of a Library folder, and the two of `1082` that undo an import with a folder. The folder stayed out of the bin on the other site, empty, and its items were at the top of the bin.

- **The bundle** has `foldersBinned` and `foldersRestored` (`foldersMoved` in `packages/server/src/change-folders.ts`), read from the rows and kept items of `930`, so a change of 0.117.0 has them too.
- **Binned:** kept as `foldersBinned` with `stagedChanges`. The publish bins them after its items, and puts each item back in its folder in the bin (`packages/content/src/folders-binned.ts`; `foldersGoing` and `binnedOutOf` decide, and are tried with cases). Each has a row of its own and its kept item, so an undo there has it.
- **With something else in it** a folder stays and is named, as the change is staged and by the publish, as that can come later.
- **Taken out:** staged as a restore of `1151` is, before the items. One that isn't there any more is named and not made, unless the change has items to put in it. A restore names no item below the folder yet: that is `1279`, so nothing in such a folder comes back either.
- **An empty folder** that isn't there any more is still not made once `1279` is built, as no item asks for it. Whether it should be is to be decided here.
- **Two staged together,** a folder binned and then taken out: it stays where it is.
- An open workspace passes on what it holds (`foldersStaged`).

The kept sequence *a Library folder binned* is off the list, with six more beside it. No operation, no command and no migration.
