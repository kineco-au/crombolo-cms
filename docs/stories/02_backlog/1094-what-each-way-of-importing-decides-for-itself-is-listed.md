# 1094 — What each way of importing decides for itself is listed

**Epic:** K — Moving content · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1090, 1119, 1120, 1123

## Story

As a developer, I want to know what an import decides after its check, straight to Main and staged, so that how to make the two one can be chosen from what is there.

## Context

Part 3 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md), accepted by the maintainer 2026-12-30. Every import starts with one check (`checkBundle` in `packages/transfer/src/check.ts`), which says of each item whether it is made, updated or left, and which fields are kept. Then one of two writes it:

- **Straight to Main,** where no workflow covers it: `packages/transfer/src/import.ts`, 906 lines, in one transaction.
- **Staged into a workspace,** where a workflow covers it or Main takes changes only from a workspace (`695`): `packages/server/src/change-transfer.ts`, 5,444 lines, which also carries a change between sites. It works out each page as it would be after the import and writes that into a locked workspace, published later.

The staged one decides again where an item goes, whether a draft stays, what goes live, its names and who may see it: it asks 37 times whether it is an import. `978` to `985` are eight stories of its answers differing from the other's, and `1085` another. `1090` takes where an item goes out of both; this is about the rest.

**Open decision, for the maintainer, once the criteria below are met.**

| | A: one path | B: one plan |
|---|---|---|
| How | An import straight to Main is staged and published at once | The check's plan says everything, and both only write it |
| For | One path: its undo, events and records are a publish's | A smaller change, with no risk to speed |
| Against | A large import pays for a workspace and a publish for each item | Two that write remain, though neither decides |
| Not known | Whether the large site of `945` is still imported fast enough | How many of the 37 are decisions |

Recommended: B, unless what is listed shows that the two that write can't be kept from deciding.

## Plan

**What has changed since this was written.** The maintainer's decision that Main is read only settles most of the choice above. After `1119` and `1120` an import to a site that has content always lands in a workspace and is published. `import.ts` is then called only for a new site's first content (`firstContent` in `bundle-install.ts`, and `serve.ts` at a first start), where there is no draft, no place, no person's change and no workflow to decide against. One thing is: a first start given several files writes them one after another, so the second can meet what the first brought. So “straight to Main, where no workflow covers it” is going, and with it the two answers for one import.

**In the code today**

- 37 lines of `change-transfer.ts` ask `asImport`, as said. Many already take the check's plan where they are given one (since `980`). `serve.ts` stages at a start **without** a plan, and there the staging decides everything itself.
- A page's times and drafts go with `1121` to `1123`, so the plan needn't say them. Criterion three lists them as “not needed, and why”.

**What is done**

1. After `1119`, `1120`, `1123` and `1090`: list the lines, here, in three tables (`change-transfer.ts`, `import.ts`, `compile.ts`): line, what is asked, decision or writing, and whether the check has it.
2. Write the type of the plan's item as it would have to be.
3. Measure: the large site of `945` as a new site's first content, written straight and staged and published, on both databases.

**To be decided:** what writes a new site's first content. **A:** it is staged and published like any import. **B:** both writers stay and write one plan. **C:** the straight writer stays for an empty site only, and everything it decides about what is there already is taken out. Recommended: C, unless the measure shows A costs little.

**Tests, risk and upgrade.** None: it lists. The measure is a script in `tests/load`, not kept in CI.

**Shares:** if the list is short, do it as the first step of `1095` and close both together.

**Size:** S.

## Acceptance criteria

- [ ] Each place where `change-transfer.ts` asks whether it is an import is listed as a decision, which the check made already or should make, or as writing.
- [ ] The same for what `import.ts` decides after the check, and for what `packages/server/src/seed/compile.ts` decides before it.
- [ ] What the check's plan would have to say of an item for neither to decide is written down: its fields and names, a draft kept, what is live in each language, who may see it, its schedules and its redirects.
- [ ] Option A is measured: the large site of `945` imported straight to Main as a new site’s first content, and staged and published at once, with time and memory on SQLite and Postgres here.
- [ ] The maintainer's decision is recorded here, and `1095`'s criteria are corrected to it. Nothing in `packages/` changes in this story.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
