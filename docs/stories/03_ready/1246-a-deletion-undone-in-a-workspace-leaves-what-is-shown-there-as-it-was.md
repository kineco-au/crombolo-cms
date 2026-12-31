# 1246 — A deletion undone in a workspace leaves what is shown there as it was

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an editor, I want a page whose deletion I undo in a workspace to be shown there as it was before, so that what I look at is what I will publish.

## Context

Found 2026-12-31 by twenty minutes of random sequences on SQLite, on the code of `1098`. The code before `1098` does the same. Both need one site only, and neither is traced.

- **Seed 341266756:** in one workspace, unpublish *Below*, move it, delete *Deep*, which is in it, and undo that. *Deep* is served there, though *Below* is taken down.
- **Seed 341261041,** with a time set for what the workspace puts up to come down, and each workspace published as a change with no workspace: unpublish *Deep*, delete *Below*, which it is in, and undo that. *Deep* is served as nothing, and the rule expects it back.

They go opposite ways, so they may be two faults, or one may be the test's rule and not the site's.

## Plan

1. **Tell fault from rule.** Play each step by step, and see what a visitor of the workspace gets before the deletion and after its undo. The second may be right as it is: undoing the deletion of *Below* needn't undo the unpublishing of *Deep*. The rule is `undoneThere` in `tests/support/operation-pairs.ts`.
2. **Where the site is wrong,** a test that fails, then the mend where a workspace's change to an item is undone. **Where the rule is wrong,** the rule, with why written here.

## Acceptance criteria

- [ ] For each of the two it is said here whether the site or the rule was wrong, and what shows it.
- [ ] A page whose deletion is undone in a workspace is shown there as just before it: live, taken down, or hidden by what it is in. A test shows any fault first.
- [ ] Both sequences pass and are off `tests/support/operation-pairs-waiting.ts`, and stay as tests, on SQLite and Postgres.
- [ ] No operation is added, so nothing joins the pairs and sequences of `938`, and no new `crombolo` command.
- [ ] Release notes, if the site changed.
