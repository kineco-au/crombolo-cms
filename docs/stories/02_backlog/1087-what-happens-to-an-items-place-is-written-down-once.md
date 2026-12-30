# 1087 — What happens to an item’s place is written down once

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1123

## Story

As a developer, I want one table that says where an item is after anything is done to it, so that a fix or a new operation is held to a rule that is written down, and not to the code as it happens to be.

## Context

Part 1 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md), accepted by the maintainer 2026-12-30. Of the 124 stories of 0.117.0 that fix a fault, 73 are about where an item is and what state it is in after two things have happened to it. Twelve files read what a workspace did to an item's place, each with conditions of its own, and the rule itself was several times found to be wrong in the tests.

This story writes the rules and changes nothing in the product. `tests/support/operation-rules.ts`, `operation-pairs.ts` and `operations.ts` already say most of it, and 123 sequences are kept by name against them.

Not to be started before 0.117.0 is out.

**Open decision, for the maintainer, before `1088` starts.** Where a workspace and Main have both changed an item's place and no answer is plainly right:

| | Asked | Worked out, as today |
|---|---|---|
| What people see | A question at the publish, as for a field changed in both | Nothing, unless it can't be done |
| The table | A short row: ask | A row for each case, with its answer |
| Risk | More questions than people want | An answer nobody expected, as in `1021`, `1054` and `1086` |

**After Main is made read only.** `1114` to `1125` are built first ([`no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md)), so the table is written without a draft in Main, a state that is going.

## Acceptance criteria

- [ ] `docs/places.md` has a table of what each operation does to an item's place: its parent, its order, whether it is in the recycle bin and what it was in, whether it is deleted, and whether it is live. It covers making, moving, ordering, binning, restoring, deleting, copying, publishing, taking down, undoing, importing and taking a change from another site, for pages, media and the Library, and says where one of the three differs and why.
- [ ] A second table says what comes of two that meet on one item: a workspace and Main since it was opened, a change and what was done after it, a file and the site. Each row ends in one of three: one of them stands, both stand, or the person is asked.
- [ ] Each row names the test or kept sequence that holds it. A row that none holds is given one, or is listed as not yet held.
- [ ] Where the product does otherwise than a row, that is listed, and each is settled as a fault with a story of its own or as a row to change. Nothing in `packages/` changes in this story.
- [ ] A pair that can't be said plainly is listed with what could be done about it (refuse the second operation, or ask), each a decision for the maintainer.
- [ ] The decision above is recorded here with the maintainer's answer.
- [ ] A test reads the tables and fails for an operation of `tests/support/operations.ts` that has no row.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it adds a doc and a test.
