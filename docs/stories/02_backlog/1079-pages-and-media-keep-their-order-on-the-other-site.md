# 1079 — Pages and media keep their order on the other site

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.120.0
**Depends on:** 1049, 1078, 1119, 1124

## Story

As an editor, I want pages in the same order on every copy of the site, so that menus read the same.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **Put in order while another is made there** by the same change: refused.
- **Put in order in a workspace that is taken while open:** the order isn't in the change at all, unsaid.
- **Put in order, then taken out of Main's bin**, taken while open: refused.
- **What an undo puts back** goes last there.
- **Two items moved into one place** by one change arrive in another order.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Until it is fixed the release notes of 0.117.0 say what is known.

## Plan

**In the code today** (`packages/server/src/change-transfer.ts`, read and not run)

- **With one made there.** The order's `before` is read after the publish made the page, and `placeAmong` has put it in its last place already. So `stageOrder` finds another order than `before`, and calls it a conflict.
- **Taken while open.** `exportWorkspace` sends no `orders`, and no `siblings` for what it made or moved.
- **In order, then out of the bin.** An item only put in order is staged before the page above it that comes out, so it is refused as in the bin.
- **After an undo.** Undone in Main, nothing records the order. After `1119` an undo is a publish, which records it, so this mends itself.
- **Two moved into one place.** An item of Main's that waits to be moved isn't among the children `placeAmong` orders, so it does nothing.

**What is changed, in order**

1. `stageOrder` leaves out of its comparison what this change made, moved in or took out of the bin.
2. `exportWorkspace` gives each parent with a waiting order its `before`, as Main has it, and its `keys`, as `orderShown` (`staging-again.ts`) has them, and `siblings` for what was made or moved. A linked workspace goes on as it does.
3. `stagePage` doesn't refuse an item whose parent the same change takes out of the bin.
4. Once all pages are staged, each parent is put in order once from `siblings`, with a waiting move given its `sortOrder`, as `backInPlace` does in `change-undo.ts`. It takes the place of the call for each page.

**Tests.** The kept sequences, off the list, failing first; `tests/change-order-carried.test.ts` for an order changed there since, still a conflict. The Library has no order: it is listed by name, so its criterion is that names are the same. Both databases.

**What may break.** An undo made before the upgrade has no order recorded, so what it put back still goes last there; the docs say so. A 0.117.0 site sends an open workspace without its order, as now. No migration.

**Goes after** `1078`, which stages orders before deletions, and `1119`. `1141` changes the neighbouring rule at the publish; either may go first. Before `1088` and `1090`.

**Size:** M.

**Found while building `1151`, 2026-12-31:** a page moved in Main, and the move undone, goes last on another site that takes both changes. `placeAmong` (`packages/server/src/change-transfer.ts`) leaves early, because the workspace's list of children lacks a page of Main's that is waiting to move. To see it: a kept sequence with `carried: true`, trees `['pages']` and the steps `Main: move Before`, `Main: undo step 1`, which says "in Above the order is Item, After, Before, not Before, Item, After". Media passes. The `leavesBin` path that `1151` added for a restore shows a way.

**Seen 2026-12-31 while `1138` was built,** by a sequence of the second site, tree `pages`, with no request in it: `one workspace: move Item`, `one workspace: bin Spare`, `one workspace: go live`, `Main: undo step 3`. It ends "in Above the order is Before, After, Item, not Before, Item, After": undoing a published move leaves another order on the second site. Moving Item with a change to Spare shows it too.

**Decided by the maintainer, 2026-12-31,** for when an open workspace carries its orders: an order given by hand in a workspace, met by a staged change that orders the same items differently, is a conflict to settle, and is never written over. It can't come about before this story: a workspace holding a staged change takes no order by hand, one opened for editing can't be staged into (`into` answers 404), and an open workspace is sent without its orders. Staging the same source again has its own check (`ordersOf`, `staging-again.ts`), tried for pages and not for media.

**A move undone, mended by `1298` and `1301`, seen 2027-01-01** once `1119` and they were in one tree: *a move undone* (pages and media) and *a move undone beside a copy of one name* pass, and are off the waiting list, kept as tests. *A page with a newer draft deleted, and that undone* has its order too, and waits for `1302` with the one of the Library.

**From `1119` on,** the kept sequences *a draft written over one both sites have, its page binned with a branch and that undone* and *the bin of a page with a newer draft undone* pass, and are off the waiting list, kept as tests. By reading, what mended them is `7b8e5c29a`: an undo leaves no draft beside what is live. It was not run commit by commit.

**Two moved into one place, mended by `1298`, 2027-01-01** (`ef939dec3`): what is staged there is placed among all that will be below the parent, with what waits to be moved. *Two moved into one, one of them taken down* is off the list and kept as a sequence that must pass. Of step 1, `stageOrder` now leaves out of its comparison what a workspace brings there without a place.

**Found by the random runs of `1124`, 2027-01-01,** on SQLite, `media` seed 331299960, with its workspaces taken while open. A workspace bins Before and then Above, which it is in; Main has an import in Above and has Item binned. Published and then undone, the other site has Above in the order After, Imported, Before, not Before, After, Imported. It waits for this story as *binned in a workspace taken while open, then what it is in, and that undone*.
What somebody sees: once the undo is taken on the other site, the same files and folders stand in another order in a folder of its media library than on the first. All of them are there, each as it was, in the same folder and open to the same people. They can be put in order by hand.
The random runs know this fault only as an order that differs on the other site, of media, at the step that undoes, where a workspace taken while open binned something (`at`, `tests/support/operation-pairs-waiting.ts`); whatever comes with it is still told.

**Mended 2027-01-01, with the same fault of pages** (`sequences` seed 374783714). An undo brings back a parent and, by itself, a child of it. `leftBelow` listed what is below the parent as Main has it, where all of it is still in the bin, so the child was placed after nothing and went last. It now lists what is in the bin where the workspace takes the parent out. *Binned in a workspace taken while open, then what it is in, and that undone* is off the waiting list and kept as a sequence that must pass, with two more.

## Acceptance criteria

- [ ] An order given by hand in a linked workspace and one that arrives for the same items are a conflict, for pages and media, and each answer works; staging again over a hand order of media is tried as it is for pages.
- [ ] A published move that is undone leaves the same order on both sites: the sequence above is kept and passes.
- [ ] A test shows each fault first, committed failing.
- [ ] After each of these the order is the same on both sites, for pages, media and Library items.
- [ ] An order changed on the other site since is still a conflict, as now.
- [ ] Each sequence kept for these passes and is off the list, and stays as a test.
- [ ] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [ ] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
- [ ] A page moved in Main and the move undone is in its place on a site that takes both, with the kept sequence above.
