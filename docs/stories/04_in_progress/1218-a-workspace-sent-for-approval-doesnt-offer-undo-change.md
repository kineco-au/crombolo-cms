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

- [x] What happens today is written here, from a run.
- [x] A workspace sent for approval has no *Undo change* on its page, and has it again once sent back or withdrawn.
- [x] The server refuses an undo in a workspace that waits, by a test.

## Implementation

**What happened, from a run** of the new browser test before the change: sent for approval, the workspace's page still had *Undo change*. Pressed, it asked "Undo the changes to …?", and once confirmed the page said "Waiting for approval, so it can't be changed." Nothing was undone.

- **Hidden** by `offersUndo` (`workspace-request-model.js`), for a workspace that is sent, which one approved, scheduled or requested is too.
- **In the tree menu and the item's *Actions*** it was offered too, tried in a browser, and is hidden by the same rule (`undoableTarget`, `workspace-undo.js`). *Copy to workspace…* stays there: the server lets a waiting workspace be copied from (`sentRefuses`).
- **The server's refusal** was held by a test already: `tests/workspace-requests.test.ts` undoes a change of a workspace that waits, and is answered 409 with those words.

No operation or command is added.

**Tests:** `tests/workspace-publish-request-model.test.ts`, and `tests/browser/workspace-send.browser.ts`: there before it is sent, gone while it waits, back once withdrawn.
