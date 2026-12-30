# 1088 — A workspace reads an item’s place from one module

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1087

## Story

As a developer, I want a workspace's view of the tree and its publish to ask one module where an item is, so that a rule is changed in one place.

## Context

Part 1 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). What a workspace did to an item's place is kept as rows of four kinds (move, order, bin, delete), and twelve files read those kinds: `workspace-merge-run.ts` in nineteen places, `documents.ts` in nine. `workspace-places.ts`, `child-order.ts` and `binned-from.ts` are a start on one module, made one fault at a time.

The module gives the place after an operation, and `merge(before, mine, theirs)`, which gives a place or a question. It implements the tables of `1087` and nothing else. The rows a workspace keeps stay as they are, so a workspace open across the upgrade needs nothing done to it.

Moving, ordering, binning and deleting are still written three times, for pages, media and the Library (part 2 of the proposal, not decided). The module is told the kind and asked by all three.

The tests' own model (`operation-rules.ts`) stays apart from it, so that each is held against the other.

## Acceptance criteria

- [ ] The module gives, for pages, media and the Library, the place after each operation of `1087`'s first table, and `merge` gives a place or a question for each row of its second. A unit test holds each row by name.
- [ ] A workspace's view of the tree, its publish plan and what the publish writes ask the module. A test lists the files that may read the kind of a workspace's row, and fails for any other.
- [ ] The pairs and the kept sequences of `938` and `1049` pass unchanged on SQLite and Postgres, and a random run of twenty minutes on each finds nothing.
- [ ] The table `workspace_pending` is as it was and there is no migration. A workspace opened on 0.117.0 with a row of each kind publishes to the same end after the upgrade, shown on the lived-in site of `954`.
- [ ] A publish answers as it did before, but for what `1087` decided otherwise. Each such change is in the release notes.
- [ ] The large benchmark of `945` is no slower than `951` would notice.
- [ ] `workspace-merge-run.ts` and `documents.ts` are shorter than at 0.117.0, with the figures here.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
