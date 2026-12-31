# 1189 — What a bundle may carry, and what a check finds, are worked out apart from reading it

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want the rules on a bundle's manifest, the findings of a check and the comparison of values to be functions of what was read, so that `1095` plans an import on parts that are tried alone.

## Context

Item 3 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). `loadBundle` (`packages/transfer/src/load.ts:695`, 190 lines, 60 branches, no awaits) checks the manifest in 706-783 and says "the file must be here" six times (821 to 924). The main loop of `checkBundle` (`check.ts:908`, 155 lines) writes the media-or-document subject line 11 times; a Library item is "document" there and "element" in `draftFinding`. `threeWayPlan` (1206) holds the comparison of values (1292-1386) that `1095`'s plan stands on.

At 1646 each planned item searches all the nodes, which is quadratic. That is left, and noted for `1095`.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. `manifestProblems(manifest, texts)` and `duplicateNodes(nodes)` out of `loadBundle`; one `needFile(path)`. Each file is still hashed once, as it is read.
2. In `check.ts`, one maker of findings that takes the item and says its subject; `languageFindings`, `editorFindings(node, editors, keeps)` and `referenceFindings(node, carried, present, expected)`.
3. `valuesDecided(node, current, base, answers, options)` out of `threeWayPlan`. Where an item is placed is left to `1090`.
4. Tables for each, with files and no database.

**What may break.** The order of findings shows in a command's output. Reading every fact up front would add statements for items that stop early, so a fact is still read only when it is needed.

## Acceptance criteria

- [ ] `manifestProblems`, the three makers of findings and `valuesDecided` are tried by tables with no database.
- [ ] Every finding has the words, the code and the order it had: a test holds a check's whole answer for six bundles, made before the first change.
- [ ] A bundle is read once and each file hashed once, as before, held by a count.
- [ ] `1095`'s doc names these functions as what its plan calls.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
