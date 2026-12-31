# 1218 — A workspace sent for approval doesn’t offer Undo change

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody whose workspace waits for approval, I want its page to offer only what I can do, so that I am not offered a button that is refused.

## Context

Read 2026-12-31 while `1138` was built, in `packages/backoffice-host/plugin/workspaces-page.js:316`, and not tried: a workspace sent for approval still offers *Undo change* on its page, though it is read only while it waits. `1138` hides it for a workspace that is requested.

## Plan

1. Tried first: whether the button shows, and what pressing it answers.
2. Hidden while the workspace is sent, as while it is requested, by the page's model, with its model test.
3. The server's refusal is held by a test, so the button isn't what keeps it.

## Acceptance criteria

- [ ] What happens today is written here, from a run.
- [ ] A workspace sent for approval has no *Undo change* on its page, and has it again once sent back or withdrawn.
- [ ] The server refuses an undo in a workspace that waits, by a test.
