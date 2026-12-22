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

Taken 2026-12-22:

1. **The names:** the test helper is `intercept(action, form)`, and the command
   `crombolo components intercept <action> field=value`.
3. **A journey in a test** (2026-12-22): the helper returns the scratch store its run used and
   takes one, `intercept(action, form, { scratch })`, so a test can create a member in one call
   and update it in the next. The command takes `--scratch <file>`, written and read back, so a
   journey can be tried a step at a time.
2. **The words:** the column "Intercepted"; "Nothing" where an action wraps nothing; "Default" or
   "Its own" for its rule.

## Design

Approved 2026-12-22, with the column's heading shortened to "Intercepted": "Every action, with what
is intercepted", "An action module says what is intercepted" (the tree's mark included) and "On
the command line and in the log", on the board "Story 645: server actions in the back office"
(https://claude.ai/artifact/RpLqH6Hy5e7nebncCjUi3Q).

## Acceptance criteria

- [ ] Opening Actions lists every action with what uses it, what it has intercepted, and whether its
      rule is the default or its own.
- [ ] An action module's panel says the same of each action it exports, and the tree marks a module
      that has something intercepted.
- [ ] An operation whose description is not a plain string is shown as an operation, unnamed.
- [ ] `crombolo components list --actions` prints the same columns, and takes `--json`.
- [ ] `intercept(action, form)` runs an action as anywhere but the live site would, and returns
      its result, what was intercepted and its scratch store; given `{ scratch }` it runs against
      that store, and a test creates a member in one call and updates it in the next.
- [ ] `crombolo components intercept <action> field=value` runs an action that way and prints
      what was intercepted, with `-o json`. Nothing is stored or sent. `--scratch <file>` reads
      the store from the file and writes it back after, so the next step sees what this one made.
- [ ] Unit tests of what is read from an action's code, and a browser test of the list and a module.
- [ ] `docs/writing-components.md`, `docs/rendering.md`, `docs/testing.md` and the release notes.
