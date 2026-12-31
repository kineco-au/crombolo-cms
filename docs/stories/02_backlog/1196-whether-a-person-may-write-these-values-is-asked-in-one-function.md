# 1196 — Whether a person may write these values is asked in one function

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want settling a conflict and copying an item to ask one function whether a person may write a field, so that the rule is tried as a table and the two can't drift.

## Context

The first step of item 10 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). In `packages/server/src/workspaces.ts`, `mayNotChange` (2714, settling a conflict) and `copyRefusal` (3738, copying an item) each work out whether a person may write a value: the act and the language, the shared field, the block's language, the property. The rules themselves are pure functions in `packages/content/src/policy.ts` already (`deniedSharedWrite`, `deniedBlockLanguage`, `deniedPropertyWrites`, `environmentsApart`); what is written twice is asking them.

**They differ in more than this doc said,** and each difference is kept:

| | Settling | Copying |
|---|---|---|
| What is written | one field | the whole item |
| Environments | not told apart | told apart |
| Fields named in the refusal | the first | all of them |
| The properties come from | the workspace it is settled in | the workspace it is copied from |

**What they read:** where the item stands, the item, its type's properties. **What they write:** nothing.

Also read: `copiedItem` (3701) and `changedItem` (4058) are nearly the same; the check for locked code is at five places (2724, 3651, 3841, 4223, 5957) and keeping the files still in conflict at four.

The actions on one item as a file (about 780 lines), the route table by family and the publish page's reader are left for a later story.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it, so the first step is to find each function again and to correct this doc where it has changed. Read on 2026-12-31 on the 0.118.0 branch at `552a0b692`. Nothing was run. The line numbers are of that day and will move.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

**What it waits for.** `1091`, in 0.118.0, has each route name what it asks, and `1119` and `1123` touch this file. Step 1 reads both functions again after them; the rest is firm. `1184` waits for this one.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Read both functions again** once `1091`, `1119` and `1123` are in.
2. **Hold what there is,** and have it reviewed before anything moves: `tests/may-write-values.test.ts` settles and copies for the twelve cases below and keeps whether each is refused, with its words.
3. **`mayWriteValues(principal, {kind, before, after, properties}, {environments})`** in `packages/content/src/policy.ts`. It answers a reason or nothing: `{why: 'shared', alias}`, `{why: 'block-language'}` or `{why: 'properties', fields}`, asked in that order. It answers a reason and not words, as one caller names a field and the other names all.
4. **`asksProperties(principal, kind)`** says whether the properties are needed, so that they are read only then. A read that fails is the caller's to answer, and is not turned into an empty list inside the function.
5. The two callers ask it and word the reason. The act, the place and the language of the item stay with them.
6. **`codeLockedFor(area)`** for the five places, each answering with the status it has, and **`stillInConflict(files)`** for the four.

**The twelve cases,** each for settling and for copying: a language not worked in, by name and by value; a shared field; a shared field left as it was; a block in another language; one's own language in a block; a property not writable; two not writable; an environment's own value; media with a shared field; a Library item; somebody with every right.

**Risk.** These are permission checks: one that allows more than before is a hole. Step 2 is made from the code as it was and is not changed by the later steps.

**Pinned today by** `workspace-copy.test.ts`, `workspace-copy-cli.test.ts`, `workspace-copy-keeps-what-was-made.test.ts`, `workspace-update.test.ts` and `workspace-update-cli.test.ts`.

## Acceptance criteria

- [ ] `mayNotChange` and `copyRefusal` both ask `mayWriteValues`, tried by a table with no site.
- [ ] Each refuses what it refused and allows what it allowed, with the same words: a test holds both for twelve cases, made before the first change and reviewed.
- [ ] The five checks for locked code are one function, each with the status it had.
- [ ] `tests/workspace-copy.test.ts` and `workspace-update.test.ts` pass unchanged.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
