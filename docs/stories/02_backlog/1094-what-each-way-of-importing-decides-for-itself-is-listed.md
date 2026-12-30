# 1094 — What each way of importing decides for itself is listed

**Epic:** K — Moving content · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1090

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

## Acceptance criteria

- [ ] Each place where `change-transfer.ts` asks whether it is an import is listed as a decision, which the check made already or should make, or as writing.
- [ ] The same for what `import.ts` decides after the check, and for what `packages/server/src/seed/compile.ts` decides before it.
- [ ] What the check's plan would have to say of an item for neither to decide is written down: its fields and names, a draft kept, what is live in each language, who may see it, its schedules and its redirects.
- [ ] Option A is measured: the large site of `945` imported straight to Main, and staged and published at once, with time and memory on SQLite and Postgres here.
- [ ] The maintainer's decision is recorded here, and `1095`'s criteria are corrected to it. Nothing in `packages/` changes in this story.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
