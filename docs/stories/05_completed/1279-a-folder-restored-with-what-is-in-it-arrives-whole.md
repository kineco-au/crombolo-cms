# 1279 — A folder restored with what is in it arrives whole on a site that had deleted it for good

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who takes changes from one site to another, I want what was restored on the first to arrive with everything in it, so that the second isn't missing pages or files that nobody mentions.

## Context

This was the first step of `1153`, taken out and built by itself, as it needs nothing that `1153` waits for. `1153` keeps the rest: a branch the other site has part of in its bin, another place, the days, and changes that pass between 0.117.0 and this release.

Found 2026-12-31 by `tests/put-back-in-main.test.ts`, as it was brought up to `1151`. Its tests of a restore had stopped earlier, at the kind of the change, since `1151` was built.

One site restores an item with others in it. The other had moved the same item to its recycle bin and emptied that, and then takes the change. So all of it has to be made again there.

| Restored | What the change carries | What the other site has after | What it is told |
|---|---|---|---|
| A page with pages below it | The page alone | The page alone | That one page arrives not live. Nothing of those below |
| A media folder | The folder alone | The folder, empty | Nothing |
| A Library folder with a folder and items in it | The two folders, and none of the items | Nothing of it | “The folder "Item" isn’t here any more, so it isn’t put back.” |

It answers 200 each time. An item with nothing in it arrives whole, and so does a branch the other site still has in its recycle bin.

**Since when** (run on SQLite, 2027-01-01):

- **Media and Library folders** arrive whole at the commit before `fa3515dc5` (`1151`) and don't at it. That commit is in no release.
- **A page with pages below it** arrives alone at both, and in 0.117.1. Binned and restored again there on the first site, with both changes taken, it is still alone. Exporting the branch from the first site and importing it on the second brings those below.

**Three things beside it, on the command line in the site's own folder** (tried on this release's code, 2027-01-01; each was seen on 0.117.1):

- **A page binned and restored was in no change.** Now each is: the workspace that bins it is a change once it is published, and `crombolo recycle-bin restore` makes one named *Restore* and the page's name.
- **`crombolo site apply` of a package that holds pages only** still begins “Site package: replaces this site's code, config and dependencies” (`packages/cli/src/support/describe.ts`).
- **`crombolo site import` of the same folder** still lists seven of the site's files to remove, and offers `--replace`.

The last two are story 1316.

## Where it is

Read in the code, and the tests agree with it. All of it is where the change is made and packed, on the site it comes from.

- **What came out with the item has no version.** `cameOut` (`packages/content/src/workspace-merge-run.ts`) records each media and Library item that came out of the bin with the one restored, with no version before or after. `broughtBy` (`packages/data/src/repositories/changes.ts`), which recorded a restore before `1151`, gave each its newest version.
- **An item with no version is skipped.** Where a change is packed (`change-transfer.ts`), a row whose state can't be read is passed over: `if (!shape) continue`. Nothing says so.
- **Pages below have no row at all.** For a page, what came out with it is only named beside its place (`along`).
- **The other site makes a Library folder with the items in it** (`filed`, `change-folders.ts`). With no items carried it has no reason to. So folders with something in them should follow once the items are carried. An empty folder wouldn't.

## What to build

1. Each item that comes out of the bin with the one restored is recorded with the version it has, pages below a page too.
2. Undoing the restore, and what a change says it does, are as they were: one item restored, with so many below it.
3. A row that can't be packed is named in what the change left out, for every kind of change.

An empty Library folder is still not made on a site that no longer has it, and is named as today. Whether it should be is for `1078` to decide.

**A site that took such a change before the mend** is not put right by taking it again: it is skipped, as the site holds it already (tried, for a page and a media folder). What should do it once the mend is in is to move the item to the recycle bin on the first site, restore it, and take both changes on the second. That is to be tried by a test.

**Before the mend** (SQLite, 2027-01-01): a page, a media folder and a Library folder each arrived without what was in them, in `tests/put-back-in-main.test.ts` and in the pairs, and an item that couldn't be read was named nowhere.

## How it was built

- **Media and Library items below** have a row in the change, as before. It now keeps the version each has (`cameOut`, `newestVersions`).
- **Pages below** still have no row. A row for each was tried first: undoing the restore then put every page in the bin by itself, and the order below the page came out backwards on the other site. So the change keeps the one page, with what came out with it named beside its place, as before. Packing it adds each of those after the page, as the version it had when the change was finished (`packages/server/src/change-brought-along.ts`, with a table of cases). What a change says it does, and its undo, are untouched.
- **A change made before this release** that names what came out with an item is packed whole by it too, for a site that has not taken it yet.
- **The undo of a restored page** is packed as the deletion it is (`placeOn`, `change-transfer.ts`). Before, the other site was told to move the page into the bin, and refused: “could not be moved here”. So the sequence “carried: a restore undone” waits for `1078` no more.
- **A Library folder that the other site deleted for good** is made again there, as what is in it arrives. `tests/change-deletions-carried.test.ts` held that it is only named; that now holds for a folder with nothing in it.
- **An item that can't be read** is named in `leftOut` by what packs a change and by what packs an open workspace.

**Not in it:** an open workspace that holds an item taken out of Main's bin still names the top item alone where it is sent to another site. That is left to `1153`.

**Not here:** a folder that a change *makes*, an import's with nothing in it, is made by `1293`, on the site and on another that takes the change.

## Acceptance criteria

- [x] A page with pages below it, a media folder and a Library folder, each with what is in it, arrive whole on a site that had deleted them for good, open to the same people as on the first. (`tests/put-back-in-main.test.ts`, “is made again, with what is below it, where it was deleted”: two of these failed before, for media and the Library. The test for a page is added.)
- [x] Packing a change never skips an item without saying so.
- [x] A site that took such a change before the mend is put right by binning and restoring the item again on the first site and taking both changes, with a test.
- [x] A restore is undone as before, on both sites.
- [x] No new `crombolo` command: `crombolo recycle-bin restore` restores (`tests/restore-is-a-change-cli.test.ts`), and `crombolo workspace pull --from` brings another site's changes. A test does one after the other, for a folder with something in it.
- [x] The pairs of `938` have one more, for pages, media and the Library: restored, and taken by a second site that had deleted it for good.
- [x] Tested on SQLite and Postgres. `docs/changes.md` says what a restore carries.
