# 1090 — An import and a change from another site place items by the same rules

**Epic:** K — Moving content · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1078, 1079, 1080, 1081, 1082, 1088, 1119, 1120

## Story

As a developer who moves content between sites, I want an import and a carried change to put each item where a publish would, so that a site and its copy end the same.

## Context

Part 1 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). 30 stories of 0.117.0 are about an import or a change carried to another site, and many are an item in another place, order or state on the second site (`984`, `1040` to `1045`, `1075` to `1083`, `1085`). Where an imported item goes is decided in `packages/transfer/src/check.ts` for an import straight to Main, again in `packages/server/src/change-transfer.ts` for one that is staged or carried, and in `packages/server/src/seed/compile.ts` for content files.

This story changes who decides the place, not how many paths an import has: planning an import once is `1094` and `1095`.

## Plan

Since `1150` and `1153`, nothing is placed within a bin, and an item comes out of one only by a restore or by a change or file that has it out.

How sure: fairly. Read against the code of today, before `1078` to `1082` and `1120` change the same functions.

**In the code today**

- Much of this is done. Since `984` the check and the staging both ask `packages/transfer/src/places.ts` (`placeSide`, `orderSide`) and `order.ts` (`placedIn`, `reordered`, `inBundleOrder`).
- What still decides for itself: in `change-transfer.ts`, `stageSite` (`parentIn`, `binnedAbove`, `ordersIn`), `stagePage`, `placeAmong`, `stageOrder` and `comingOut`; in `import.ts`, the parent chosen in its first pass, the restore and `putInOrder`; in `seed/compile.ts`, `underHere` and the numbering.
- After `1119` and `1120` every import to a site that has content is staged. What writes straight to Main is left with a new site's first content (`firstContent` in `bundle-install.ts`), where there is nothing to place it against but the other files of the same start.

**What is changed, in order**

1. `places.ts` in `transfer` asks the module of `1088`, with the file as one side and the site as the other. The check and the staging follow without a change of their own.
2. `stageOrder`, `placeAmong` and `comingOut` ask it for a carried change: the change is one side, the taking site the other.
3. `stageSite` takes the place from the check's plan where it has one, and asks the module where it has none (`serve.ts` stages at start without a plan).
4. `import.ts` writes the place it is given. `compile.ts` keeps only reading a folder's files into an order.

**Tests.** The file-and-site rows of `1087`'s second table in `tests/places.test.ts`, failing first. `tests/imports-land-in-place.test.ts` and the others on `import-ways.ts`, the second site's sequences, and the `beside` jobs, on both databases.

**What may break.** A carried change that names what the other site lacks: the module answers a question, and the words stay in `change-transfer.ts`. What is sent is not touched. A workspace staged on 0.117.0 has its rows already and is published by `1088`'s rules.

**Goes after** `1088`, `1078` to `1082`, `1119` and `1120`.

**Size:** M, not L, for what `984` did already.

## Acceptance criteria

- [ ] Where an item goes is asked of the module of `1088` by an import straight to Main, by one staged into a workspace, and by a change taken from another site.
- [ ] `tests/support/import-ways.ts` holds the two ways to one answer as now, and its tests pass unchanged.
- [ ] The sequences with a second site (`1049`) pass unchanged on SQLite and Postgres, between the two as well, and a random run of twenty minutes on each finds nothing.
- [ ] What is sent between sites is as it was: a site on 0.117.0 sends to and takes from one on 0.118.0, shown by the `beside` jobs.
- [ ] An import of the large site of `945` is no slower than `951` would notice.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
