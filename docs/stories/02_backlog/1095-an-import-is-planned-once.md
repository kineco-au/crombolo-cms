# 1095 — An import is planned once

**Epic:** K — Moving content · **Priority:** should · **Size:** L · **Release:** 0.118.0
**Depends on:** 1094

## Story

As a developer who moves content between sites, I want an import to do the same whether it is written straight to Main or sent for approval first, so that the check I read is what happens.

## Context

Part 3 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). `1094` lists what each way of importing decides for itself and records which of two ways the maintainer chose: one path, or one plan that both write. The criteria below are for one plan, as recommended, and are corrected by `1094`.

## Acceptance criteria

- [ ] The check's plan says of each item everything `1094` lists. What writes it straight to Main and what stages it decide nothing more: a test fails where either reads the site to choose between two outcomes for an item.
- [ ] A change taken from another site makes the same kind of plan from a change, and content files reach it through the same check.
- [ ] `tests/support/import-ways.ts` holds the two ways to one answer as now. Its tests, and those of `978` to `985` and `1085`, pass unchanged.
- [ ] The sequences with a second site (`1049`) pass unchanged on SQLite and Postgres, and a random run of twenty minutes on each finds nothing.
- [ ] What an import answers is as it was: `crombolo site import`, `site apply` and `content import`, with `--dry-run` and `-o json`, keep their fields, and `bun run generate` changes nothing in the supported API.
- [ ] A site on 0.117.0 sends to and takes from one on 0.118.0, shown by the `beside` jobs.
- [ ] An import of the large site of `945` is no slower than `951` would notice.
- [ ] `change-transfer.ts` is shorter than at 0.117.0, with the figure here.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
