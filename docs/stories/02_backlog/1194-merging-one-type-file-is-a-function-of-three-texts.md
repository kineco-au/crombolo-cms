# 1194 — Merging one type file is a function of three texts

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want the merge of a workspace's file with Main's to be functions in a file of their own, so that what a publish does to a file is a table of base, mine and Main.

## Context

The first step of item 8 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). In `packages/server/src/workspace-schema.ts`, `mergeOf` (587), `takingFile` (622), `editedOver` (650) and `otherTypeOf` (670) capture nothing. `describeWrites` (1049-1061) says which file moved where, and `undrawnTypes` (1276) is pure given the component files. `planOver` (1333) takes the worst class at 1456 and again at 1564, where the publish has `costlier`.

`planOver` itself (247 lines, nesting 4) is left for a later story with `1183`.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. `workspace-file-merge.ts`: the four, `movedFiles` and `undrawnTypes`, with `laid`, the files of workspaces published earlier in the same publish, passed in where it is read.
2. One `costlier` for the worst class.
3. A table of base, mine and Main: unchanged, changed on one side, on both alike, on both differently, deleted on one, moved, renamed.

**What may break.** `laid` is a hidden input today: a function lifted without it would merge against Main as it was before the publish began.

## Acceptance criteria

- [ ] The functions are in one file and tried by a table with no site. Any that read a file take its text as an argument.
- [ ] `laid` is an argument of whatever reads it there, and not captured.
- [ ] `tests/publish-says-what-goes.test.ts` and `settings-files.test.ts` pass unchanged.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
