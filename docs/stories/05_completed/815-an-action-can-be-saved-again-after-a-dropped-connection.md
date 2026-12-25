# 815 — An action can be saved again after a dropped connection

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.111.1
**Depends on:** 812

## Story

As a developer editing an action in the back office, I want *Save* to work again after the connection
dropped, so that I don't lose what I typed.

## Context

Found building story `812`: when a save got no answer at all, an action's *Save* stayed disabled until the
screen was left, and the change with it. A route's and a middleware's came back. `812` kept the
difference, by an option named `staysSaving`, so as to change nothing.

## Acceptance criteria

- [x] After a save that gets no answer, *Save* can be pressed again and what was typed is still there.
- [x] Actions, routes and middleware behave the same, with no option between them.
- [x] A browser test drops the connection for one save, then saves.
- [x] No command: it adds no operation.

## Implementation

`staysSaving` is gone from `action-module.js` and `module-editor.js`. The test is in
`tests/browser/actions.browser.ts`.

**Released in 0.111.1,** 2026-12-25: the browser suite passed in CI on its commit, 265 tests.
