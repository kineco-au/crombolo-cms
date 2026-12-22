# 728 — A developer sees what each action has intercepted

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 725, 726, 727

## Story

As a developer or a reviewer, I want to see which actions have what they do intercepted off the live
site and which run it, so that I know what a preview will really do before anyone posts to it.

## Context

Stage two of the proposal [`actions-in-workspaces.md`](../../proposals/actions-in-workspaces.md),
accepted 2026-12-22. Intercepting is asked for action by action, so an action that wraps nothing
sends real email from a preview. This is where that shows.

What an action has intercepted is read from its code: whether it is wrapped in `interceptable`, and
each operation wrapped in it, found through the action's imports as "Actions it uses" finds them.

## Decisions

Open, to be asked before building:

1. **The helper's and the command's names** (the proposal's open decision 1): `runIntercepted` and
   `crombolo components try <action> field=value` (proposed).
2. **The words:** the column "Intercepted off the live site", "Nothing" where an action wraps
   nothing, and "Default" or "Its own" for its rule (proposed, as drawn).

## Design

"Every action, with what is intercepted", "An action module says what is intercepted" and "On the
command line and in the log", on the board "Story 645: server actions in the back office". To be
approved before building.

## Acceptance criteria

- [ ] Opening Actions lists every action with what uses it, what it has intercepted, and whether its
      rule is the default or its own.
- [ ] An action module's panel says the same of each action it exports, and the tree marks a module
      that has something intercepted.
- [ ] An operation whose description is not a plain string is shown as an operation, unnamed.
- [ ] `crombolo components list --actions` prints the same columns, and takes `--json`.
- [ ] A test helper runs an action as anywhere but the live site would, and returns its result and
      what was intercepted.
- [ ] A command runs an action that way and prints what was intercepted. Nothing is stored or sent.
- [ ] Unit tests of what is read from an action's code, and a browser test of the list and a module.
- [ ] `docs/writing-components.md`, `docs/rendering.md`, `docs/testing.md` and the release notes.
