# 1095 — An import is planned once

**Epic:** K — Moving content · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1094, 1189, 1192

## Story

As a developer who moves content between sites, I want an import to do the same whether it is written straight to Main or sent for approval first, so that the check I read is what happens.

## Context

Part 3 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). `1094` lists what each way of importing decides for itself and records which of two ways the maintainer chose: one path, or one plan that both write. The criteria below are for one plan, as recommended, and are corrected by `1094`.

## Plan

How sure: little, until `1094`'s list exists. This is for its option C (the straight writer kept for an empty site only), as recommended there. Under B add the last step for every site; under A `import.ts` goes and nothing replaces it.

**In the code today**

- `checkBundle` (`packages/transfer/src/check.ts`) says of each item: made, updated or left, and the fields kept. Staging takes that plan when it is passed, but not from `serve.ts`, which passes none.
- `importBundle` (`packages/transfer/src/import.ts`) decides moves, restores, kept fields and what goes live. On a new site they arise only between two files of one first start.

**What is changed, in order**

1. The plan's item says all that `1094` lists. The check fills it in.
2. `stageSite` and `stagePage` (`change-transfer.ts`) require a plan and read the outcome from it. `serve.ts` makes the check before it stages. The `asImport` lines that decide go; those that write stay.
3. A change taken from another site is turned into the same plan first, then staged by the same code.
4. `compile.ts` gives a bundle and decides nothing the check decides.
5. `import.ts` is called for a new site only, and loses what it decided about one with content. Several files given to a first start still meet each other: list what they can share in `1094`, and take it from the plan.

**Tests.** `tests/import-planned-once.test.ts`, failing first: a start that stages content files gives the outcomes the check says. A rule over the source for the first criterion. `import-ways.ts` keeps its two ways where both still exist: a new site and a staged import, compared from an empty site; cases that need content already there run staged only, and say so. The rest as the criteria have it, on both databases.

**What may break.** A start with content files, which now runs a check: time it on the large site. An import staged on 0.117.0 is published as it is, since its rows are written. What is sent between sites is not touched.

**Goes after** `1094` and `1090`; `1078` to `1082` before both.

**Size:** L as written; M if C is chosen and `1094` finds few decisions.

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
