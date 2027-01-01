# 1304 — A workspace's tree shows it as it will be: moves, orders and what is binned

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.120.0 (provisional)
**Depends on:** —

## Story

As someone who works in a workspace, I want its tree to show the pages where they will be once it is published, so that I can see what I moved, put in order and deleted without publishing it.

## Context

A workspace's tree shows Main's places and Main's order. What it moves, puts in order or moves to the recycle bin is listed under *Changes*, and shows in the tree only once published ([workspaces.md](../../workspaces.md), "What a workspace holds"). An order made there isn't shown afterwards, and what it restores is still in the recycle bin's list. `1301` counts both in an order, and leaves the tree as it is.

`leftBelow` (`packages/data/src/child-order.ts`) already reads what will be below one parent, in order.

## What it reaches

- **The tree** of pages, media and Library items, and whether an item has anything below it.
- **The siblings around an item** (`siblings` in `nodes.ts`), which the tree opens at.
- **The collection lists,** their filters and their sorting (`DocumentListingRepository`).
- **Paging:** each list is paged in the database by Main's order now.
- **Who may see what:** a start node and a page's own rules are asked by where an item is, so it must be where the workspace has it.
- **The recycle bin's list,** which has what the workspace binned, and not what it restores.
- **The pairs and sequences of `938`,** whose rules say that an item is shown, and put in order, where Main has it, and `tests/in-some-list.test.ts`: each item is in one list, and never in none.

## Plan

1. **A design board first,** approved before anything is built: how what is moved, put in order, binned and restored looks in the tree, and what the recycle bin of a workspace has.
2. The rules of the pairs and sequences, failing first.
3. One read of what is below a parent in a workspace, paged, that each list uses.

## Acceptance criteria

- [ ] The design board is approved.
- [ ] A workspace's tree, sibling windows and collection lists show each item where a publish would put it, in that order, for pages, media and Library items, on both databases.
- [ ] Each item is in one list, and nobody is shown one they may not see where the workspace has it.
- [ ] A long list is still read a page at a time.
- [ ] `crombolo content` lists the same in a workspace.
- [ ] The pairs and sequences of `938` hold the new rule.
