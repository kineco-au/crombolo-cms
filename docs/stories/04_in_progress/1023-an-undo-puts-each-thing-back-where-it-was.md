# 1023 — An undo puts each thing back where it was

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.117.0
**Depends on:** 1017, 1018

## Story

As an editor, I want an undo to put each thing back where it was or say why it can’t, so that nothing turns up somewhere else.

## Context

Found by the random sequences of `938`, 2026-12-29. Each fault is reproduced, in its fewest steps, by a named test in `tests/support/operation-sequences-kept.ts`, which is on the waiting list and comes off it with the fix. None is traced to its line yet.

- **Undoing a publish leaves what it did to a Library item in the bin,** its text or its place, unsaid.
- **Undoing the undo of a binned Library folder does nothing,** unsaid, once something is put in the folder.
- **An undo puts a page at the top level** when what it was in is gone, unsaid.
- **An undo leaves a page where it is** when what it was in is in the bin, unsaid.
- **What is changed in the bin can’t have that undone:** *Something it changed was changed again since*, though nothing was.

**More of its kind, found by the sequences run for `1021`,** 2026-12-29, each kept by name in `tests/support/operation-sequences-kept.ts` and on the waiting list:

- **Binned or deleted in a workspace and in Main, each at another level, then undone:** the item is at the top of the bin or the tree, not in what it was in.
- **Binned in both and changed in the workspace,** media keeps the changed text when the publish is undone, as Library items do.
- **A publish that changed nothing of an item’s,** undone, sets it live again once Main has taken it down.
- **What an undo binned and is then taken down** can’t have that undone: *Something it changed was changed again since*. Pages in Main, and Library items by a workspace’s publish.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Each is put back as it was, or the undo says before it starts what it can’t put back and why, for pages, media and Library items, in Main and in a workspace.
- [ ] Nothing is put at the top level unless it was there, or the person is told.
- [ ] An undo is refused for a later change only where there is one.
- [ ] Its tests are off the waiting list of `938`, and pass, and five minutes of `bun run docker:test:sequences` find nothing more of its kind.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
