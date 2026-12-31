# 1189 — What a bundle may carry, and what a check finds, are worked out apart from reading it

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want the rules on a bundle's manifest, the findings of a check and the comparison of values to be functions of what was read, so that `1095` plans an import on parts that are tried alone.

## Context

Item 3 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md).

- **`loadBundle`** (`packages/transfer/src/load.ts:695`), 283 own lines, no awaits. It checks the manifest (706-783), reading the text of the components and settings carried where there are any (`formNameRefusedIn`, `routesBeforeIn`). "The manifest says this file is carried, and it is not" is written five times, and a sixth in other words for sealed values.
- **`checkBundle`** (`check.ts:492`), **846** own lines; the proposal had 155, for its main loop alone. The subject of a finding, media or document, is written in about eleven findings. A Library item is "document" there and "element" in `draftFinding` (1548).
- **`threeWayPlan`** (1208), 277 own lines, holds the comparison of values that `1095`'s plan stands on.

**What they read, decide and write.** `loadBundle` reads the folder and writes nothing. `checkBundle` reads the bundle, and for each item the site's own, its editors and what it refers to, one item at a time and only when needed; it writes nothing. What they decide is which findings, in what words and order. In the comparison of values the only read is `languagesLost`, which asks for a type's name to word a finding.

Each planned item searches all the nodes, which is quadratic. That is left, and noted for `1095`.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it, so the first step is to find each function again and to correct this doc where it has changed. Read on 2026-12-31 on the 0.118.0 branch at `552a0b692`. Nothing was run. The line numbers are of that day and will move.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

**What it waits for.** Every step is firm. `1078` to `1081` and `1087` change where items are placed, in 0.118.0; `1090`, in 0.119.0, places an import's items. This story touches no placing: `misplacedUnder`, `stagedOrder` and the folder checks stay as they are. If `1090` is built first, read `threeWayPlan` again. `1095` waits for this one.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Hold what there is.** `tests/check-answers.test.ts` keeps the whole answer of a check, and of `loadBundle`'s problems, for six bundles: clean, one with every manifest fault, one with missing files, a language that would be lost, editors not here, references that break. Made before the first change.
2. **`manifestProblems(manifest, texts)`** and **`duplicateNodes(nodes)`** out of `loadBundle`, in `manifest-problems.ts`. `texts` are the carried files the rules read, by path. One `needFile(path, held)` for the five; the sealed one keeps its words.
3. **`findingFor(node)`** in `check.ts`: a maker of findings that knows the item's subject. It keeps "document" for a Library item, as an answer in JSON shows it.
4. **`languageFindings(node, languages)`**, **`editorFindings(node, editors, keeps)`** and **`referenceFindings(node, carried, present, expected)`**, in `check-findings.ts`. Each is given what was read and answers findings.
5. **`valuesDecided({node, current, base, editors, answers, options})`** gives, for each value, whose it is, what is kept, and the blocks whose languages would be lost. The caller asks for the types' names and words those.
6. `checkBundle` and `threeWayPlan` call them. A fact is still read for an item only when the item gets that far.

**Tables of cases.** `manifestProblems`: each rule broken alone, and two at once for the order. The findings: an item new, here, in the bin; page, media and Library. `valuesDecided`: a value changed in the file, here, in both alike and in both differently; with no base; in one language; in an environment; answered to keep and to take.

**Risk.** The order of findings shows in a command's output, and in `loadBundle` some problems are said before a node's own on purpose: step 1. Reading every fact up front would add statements for items that stop early: a count over a bundle of 200 items, with `tests/support/query-count.ts`, is made first.

**Pinned today by** `content-check.test.ts`, `content-bundle.test.ts`, `bundles.test.ts`, `bundle-install.test.ts`, `imports-keep-answers.test.ts`, `imports-land-in-place.test.ts`, `import-order.test.ts`, `media-language-bundles.test.ts` and `transfer-rehearse.test.ts`.

## Acceptance criteria

- [ ] `manifestProblems`, the three makers of findings and `valuesDecided` are tried by tables with no database.
- [ ] Every finding has the words, the code and the order it had: a test holds a check's whole answer for six bundles, made before the first change.
- [ ] A bundle is read once and each file hashed once, as before, held by a count.
- [ ] A check of 200 items sends no more statements than before, held by a count on both databases.
- [ ] `1095`'s doc names these functions as what its plan calls.
- [ ] `checkBundle` is still on the list of `1186`, shorter: its loop goes with `1095`.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
