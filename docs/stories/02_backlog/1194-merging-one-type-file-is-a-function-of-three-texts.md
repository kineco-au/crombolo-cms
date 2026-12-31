# 1194 — Merging one type file is a function of three texts

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want the merge of a workspace's file with Main's to be functions in a file of their own, so that what a publish does to a file is a table of base, mine and Main.

## Context

The first step of item 8 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), in `packages/server/src/workspace-schema.ts` (2,823 lines).

| | Line | What it is |
|---|---|---|
| `mergeOf` | 622 | a file from its base, the workspace's and Main's: merged, taken or in conflict |
| `takingFile` | 657 | one side's file, where a person picked |
| `editedOver` | 683 | what a file changed over another |
| `otherTypeOf` | 704 | whether two files are two types |
| in `describeWrites` | 1111 | which file moved where: what is gone, what came |
| `undrawnTypes` | 1362 | types that no component draws; it reads the component files |
| the worst class | 1547, 1665, 2723 | found with a table `RANK` of the file's own, where core has `costlier` |

The first four read nothing and write nothing. They are given three texts and, for a type, Main's definitions, which a type file may name.

**One thing this doc had wrong.** `laid`, the files of workspaces published earlier in the same publish, is read by none of the four. It is read by what gives them Main's text (`sharedText`, `layOver`, `planOver`), and reaches `undrawnTypes` through the component files. There it becomes an argument.

`planOver` itself (1421, 282 own lines) is left for a later story, after `1183`.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it, so the first step is to find each function again and to correct this doc where it has changed. Read on 2026-12-31 on the 0.118.0 branch at `552a0b692`. Nothing was run. The line numbers are of that day and will move.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

**What it waits for.** The four are firm. `1098` and `1220` change what is around them, and `1239`, being built now, is in this file: step 1 reads the callers again. `1183` waits for this one.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Read the callers again** once `1098`, `1220` and `1239` are in.
2. **`workspace-file-merge.ts`** with the four, moved as they are and exported. Their callers import them.
3. **`movedFiles(writes, beforeOf)`** out of `describeWrites`: pairs of paths, from what is gone and what came.
4. **`undrawnTypes(types, componentTexts)`**: the caller reads the texts, over `laid`, and passes them.
5. **`costlier`** from core in the three places, and `RANK` goes.

**Table of cases.** `mergeOf` for a type, a component, the settings and the dictionary: unchanged; changed on one side; on both alike; on both in different places; on both in the same place; deleted on one side and changed on the other; deleted on both; no base; a type that can't be read. `takingFile`: each side, with a file that isn't there. `movedFiles`: one moved, two moved, one renamed with its text changed, one deleted beside one made. `undrawnTypes`: a component given by a workspace published just before.

**Risk.** A function given Main's text from before the publish began would merge against the wrong file. No function here fetches Main's text; the caller does, as now, and a test publishes two workspaces that change one type.

**Pinned today by** `workspace-schema.test.ts`, `workspace-schema-api.test.ts`, `workspace-update.test.ts`, `settings-files.test.ts`, `publish-says-what-goes.test.ts`, `change-files.test.ts`, `table-rows.test.ts` and `type-layout-published.test.ts`.

## Acceptance criteria

- [ ] The functions are in one file and tried by a table with no site. Any that needs a file takes its text as an argument.
- [ ] None of them reads `laid`: what it changes reaches them as an argument.
- [ ] Two workspaces published together that change one type give the type both changes, held by a test.
- [ ] One order of classes is used in the file, core's.
- [ ] `tests/publish-says-what-goes.test.ts` and `settings-files.test.ts` pass unchanged.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
