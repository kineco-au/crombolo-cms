# 1196 — Whether a person may write these values is asked in one function

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want settling a conflict and copying an item to ask one function whether a person may write a field, so that the rule is tried as a table and the two can't drift.

## Context

The first step of item 10 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). In `packages/server/src/workspaces.ts`, `mayNotChange` (2644) and `copyRefusal` (3626) each work out whether a person may write a field's value: the act and the language, the shared field, the block's language, the property. They differ in one thing that is meant: only the copy separates environments.

Also read: `copiedItem` (3589) and `changedItem` (3942) are nearly the same; the check for locked code is at five places and keeping the files still in conflict at four.

The actions on one item as a file (about 780 lines), the route table by family and the publish page's reader are left for a later story.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. `mayWriteValues(principal, item, properties, before, after, {environments})` in `packages/content/src/policy.ts` or beside it, returning the words of the refusal or nothing.
2. Both callers read what it needs and ask it. A read that fails is the caller's to answer, and is not turned into an empty list inside the function.
3. One `codeLockedFor(area)` and one `stillInConflict(files)`.
4. A table: a language not worked in, a shared field, a block in another language, a property not writable, an environment's own value.

**What may break.** These are permission checks: one that allows more than before is a hole. The table of the second criterion is made from the code as it was, and reviewed, before anything moves.

## Acceptance criteria

- [ ] `mayNotChange` and `copyRefusal` both ask `mayWriteValues`, tried by a table with no site.
- [ ] Each refuses what it refused and allows what it allowed, with the same words: a test holds both for twelve cases, made before the first change.
- [ ] `tests/workspace-copy.test.ts` and `workspace-update.test.ts` pass unchanged.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
