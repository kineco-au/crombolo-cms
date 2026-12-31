# 1175 — Whether two workspaces clash is asked one way

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1088, 1174, 1191

## Story

As an editor, I want the same answer about a clash wherever I meet it, so that what I settle once stays settled.

## Context

Item 4 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). Publishing together, scheduling and releases compare two workspaces by different code: one by `JSON.stringify`, one treating empty values as equal (checked by a second reading). The answer is kept in four ways. Faults: `789`, `907`, `967`, `971`, `1027`.

One question, asked of the merge that `1088` builds, and one stored answer. Then most of `scheduled-in-main.ts` (1,067 lines), which watches each write to Main, has nothing left to watch.

A fault read on the way, to be shown by a failing test first: two workspaces in a release that give a page different templates can't be settled by picking one.

All of it was read in the 0.117.0 code and not run, so the first step is to hold what is said here with a test or a count, and to correct this doc where it is wrong.

## To decide

**A pick in a release.** Today, picking one workspace's version of a page changes the other workspace, and that restarts its approval.

| | Means | For | Against |
|---|---|---|---|
| **A, the pick is the release's** | The other workspace is left as it is; the release remembers the answer | No approval restarts over a choice made at release time; one stored answer | The workspace, published alone later, still clashes with Main and is asked again |
| **B, as today** | The other workspace is changed | Published alone later, it doesn't clash | An approved workspace is changed by someone else's choice, and its approval starts again |

I recommend A. The maintainer chooses before the build.

## Plan

An outline. It is planned in full before it is built.

1. The three comparisons and the four stores, in a table here, with where they answer differently for the same two workspaces. A test for each difference, failing.
2. One `clashesBetween(a, b)` over `1088`'s merge, and one table for what was answered.
3. The three callers ask it. `scheduled-in-main.ts` keeps only what still has something to watch.
4. A migration carries answers already given.

## Acceptance criteria

- [ ] Publishing together, scheduling and a release give the same clashes for the same two workspaces: one test runs the three over a table of cases.
- [ ] An answer given in one place is known in the others, and survives the upgrade.
- [ ] Two workspaces that give a page different templates are settled by picking one.
- [ ] What a pick does to the other workspace is as decided above, and an approval restarts only where that says.
- [ ] The pairs and the kept sequences of `938` pass unchanged on SQLite and Postgres.
- [ ] `crombolo workspace conflicts` and `release conflicts` answer the same for the same pair.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes, with what people would notice.
