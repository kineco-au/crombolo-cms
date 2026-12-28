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

- [ ] A test shows the fault first, for media and for the Library.
- [ ] After an import, media, media folders, Library items and Library folders under one parent stand in the bundle's order, by the rule pages have: only the
      slots the carried ones hold, and an order only the site changed is kept unless it is a replace.
- [ ] The same for an import into a workspace that is then published, with `--profile`, and for a change sent between sites.
- [ ] Undoing the import puts the order back.
- [ ] No new `crombolo` command: `site import` and `site apply` do it. `docs/content-transfer.md` says so, with tests on SQLite and Postgres and release notes.
