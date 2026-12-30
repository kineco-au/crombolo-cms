# 1090 — An import and a change from another site place items by the same rules

**Epic:** K — Moving content · **Priority:** should · **Size:** L · **Release:** 0.118.0
**Depends on:** 1088

## Story

As a developer who moves content between sites, I want an import and a carried change to put each item where a publish would, so that a site and its copy end the same.

## Context

Part 1 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). 30 stories of 0.117.0 are about an import or a change carried to another site, and many are an item in another place, order or state on the second site (`984`, `1040` to `1045`, `1075` to `1083`, `1085`). Where an imported item goes is decided in `packages/transfer/src/check.ts` for an import straight to Main, again in `packages/server/src/change-transfer.ts` for one that is staged or carried, and in `packages/server/src/seed/compile.ts` for content files.

This story changes who decides the place, not how many paths an import has: planning an import once is part 3 of the proposal, and not decided.

## Acceptance criteria

- [ ] Where an item goes is asked of the module of `1088` by an import straight to Main, by one staged into a workspace, and by a change taken from another site.
- [ ] `tests/support/import-ways.ts` holds the two ways to one answer as now, and its tests pass unchanged.
- [ ] The sequences with a second site (`1049`) pass unchanged on SQLite and Postgres, between the two as well, and a random run of twenty minutes on each finds nothing.
- [ ] What is sent between sites is as it was: a site on 0.117.0 sends to and takes from one on 0.118.0, shown by the `beside` jobs.
- [ ] An import of the large site of `945` is no slower than `951` would notice.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
