# 947 — An import keeps the order of media and Library items

**Epic:** K — Moving content · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who copies a site to another, I want its media and Library items to arrive in the order I gave them, as its pages do, so that the two sites read the same.

## Context

Asked for by people who host Crombolo, 2026-12-28, on 0.116.0, and confirmed in the code the same day. `892` publishes an order given in a workspace. An import
of a whole site still orders pages alone: in `packages/transfer/src/import.ts` the nodes a run made are placed only where `node.kind === 'document'`, and
the pass that follows a new order in the bundle leaves out every other kind. The bundle carries `sortOrder` for all of them.

**To see it:** two sites. Upload four files to one, export it whole, and import that into the other as a replace. The media of the second stand in another
order among their siblings. Sorting the first's media and importing again changes nothing in the second.

**Decided** (2026-12-28): it is a fault, as `docs/content-transfer.md` says that order is the bundle's among the siblings it carries, of every kind. It is fixed in
0.117.0, with `836`, which changes the same file.

## Plan

1. **A failing test for each kind,** then the check (`packages/transfer/src/check.ts`), which decides a new order for pages alone, and the import's two ordering
   steps, for media and Library items by the same rule.
2. **Library folders** are made by `FolderRepository`, in the bundle's order. Whether they hold an order of their own is looked at first: if they are listed by
   name there is nothing to carry, and this story says so.
3. **Undo:** what an import applied already records each item's order (`content_applied`), so the undo is tried and mended only if it fails.
4. Built with `836`, in the same checkout.

## Acceptance criteria

- [x] A test shows the fault first, for media and for the Library.
- [x] After an import, media, media folders, Library items and Library folders under one parent stand in the bundle's order, by the rule pages have: only the
      slots the carried ones hold, and an order only the site changed is kept unless it is a replace.
- [x] The same for a change sent between sites, and for what an import into a workspace makes or moves. A new order alone, of what is there already, is left to `984`, for pages as well.
- [x] Undoing the import puts the order back.
- [x] No new `crombolo` command: `site import` and `site apply` do it. `docs/content-transfer.md` says so, with tests on SQLite and Postgres and release notes.

## Implementation

**The fault, shown first** (`tests/import-order.test.ts`): media and Library items stood in the order the run made them, and a new order in the bundle changed nothing. Two
faults of pages showed with them: a replace kept the site's own order, and undoing an import left its order, so the undo did need mending.

- **Library folders hold no order of their own.** The Library's tree lists folders by name, as blueprints' does, and `FolderRepository` has no way to sort them. There is nothing to carry.
- **One rule for pages, media and Library items** (`packages/transfer/src/order.ts`), which the check and the import both use. An item is ordered among those the bundle carries
  under the same parent, of its own kind, in the places they hold.
- **A replace takes the bundle's order** whoever moved one, pages included, and the check counts as changed only those that stand elsewhere.
- **The run records each parent's children** as they stood and as it left them. The undo puts them back unless they were put in another order since, and can itself be undone.
- **A publish of a workspace** records the order of media and Library items as it did of pages, so it is undone, and goes to another site. At the top level each is named by its tree's
  object type (`orderedUnder`, `packages/data/src/child-order.ts`): a site on an earlier release finds no page of that key and leaves the order alone.
- **Left as it is for pages:** an import into a workspace, a replace too, places what it makes or moves. A new order alone, of what is there already, is not staged. `984` does it for all of them,
  as it changes how pages are staged and how the same file is staged again (story `877`).
- Media sorted straight in Main is in no change, as no media written there is; it goes with the next copy of the site.

No migration, no new command.
