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

## Implementation

**The site was right in both, and the rule was wrong, for two reasons.** Played step by step, *Deep* is served after the undo exactly as just before the deletion. The rule is `undoneThere` in `tests/support/operation-pairs.ts`.

- **Seed 341266756:** *Deep* was live by itself in *Below*, which was taken down, and is so again. The rule took any page moved there and not live as one that came out of the recycle bin, and expected what is in it to be a draft. A move out of the bin does that; another move doesn't. It now keeps what came out of the bin apart (`outOfBinThere`).
- **Seed 341261041:** *Deep* had been taken down by itself before *Below* was deleted, and is down still. Undoing the deletion of *Below* needn't undo that. The rule didn't remember it, and expected *Deep* as Main has it. It now remembers what was taken down there by itself (`downThere`), until it is set to go live or its own changes are undone.

Both sequences are kept in `tests/support/operation-sequences-kept.ts`. `tests/operation-rules.test.ts` holds each rule to a fault: where the undo leaves *Deep* otherwise than it was, it is said. The site didn't change, so there is no release note.

## Acceptance criteria

- [x] For each of the two it is said here whether the site or the rule was wrong, and what shows it.
- [x] A page whose deletion is undone in a workspace is shown there as just before it: live, taken down, or hidden by what it is in. A test shows any fault first.
- [x] Both sequences pass and are off `tests/support/operation-pairs-waiting.ts`, and stay as tests, on SQLite and Postgres.
- [x] No operation is added, so nothing joins the pairs and sequences of `938`, and no new `crombolo` command.
- [x] Release notes, if the site changed.
