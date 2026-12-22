# 725 — A developer wraps an operation so that it happens only on the live site

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 724

## Story

As a developer, I want to wrap a call to a mail or payment service so that it is performed on the
live site and intercepted everywhere else, so that one piece of code is safe in a preview and real
in production.

## Context

Stage two of the proposal [`actions-in-workspaces.md`](../../proposals/actions-in-workspaces.md),
accepted 2026-12-22. `interceptable(does, run, options?)` wraps one operation of the developer's
own. Nothing is intercepted unless it is wrapped.

| Posted from | `preview` | `workspace` | A wrapped operation |
|---|---|---|---|
| The live site | `false` | none | performed |
| Main's preview of a draft | `true` | none | intercepted |
| A workspace's site | `false` | its name | intercepted |
| A workspace's preview | `true` | its name | intercepted |

Today a form posted from Main's preview runs for real. Once an operation is wrapped it is
intercepted there too.

## Decisions

Decided (maintainer, 2026-12-22): the names `interceptable`, `whenIntercepted` and `shows`; wrapped
only, in Main's preview too; the table above as the default.

Open, to be asked before building:

1. **Code that is not an action** (the proposal's "Not yet covered", 1): a route handler,
   middleware, a content event and a template may wrap an operation as an action may (proposed); or
   actions and what they call alone.
2. **A job** (2): it has no request. It takes `preview` and `workspace` from the post that queued it
   (proposed); or always performs.
3. **A log line** for each intercepted operation off the live site, without what it `shows`
   (proposed); or none.

## Design

"After a post, the page lists what was intercepted", on the board "Story 645: server actions in the
back office". To be approved before building.

## Acceptance criteria

- [ ] `interceptable(does, run, options?)` from `@crombolo/crombolo/server`: on the live site it
      calls `run` and returns what it returns; anywhere else it does not call `run`, and returns
      `options.whenIntercepted({ preview, workspace })`.
- [ ] The types require `whenIntercepted` when `run` returns a value.
- [ ] It reads where it is from the request, so one in a helper makes every action that calls the
      helper safe, with no change to them.
- [ ] After a post where something was intercepted, the page lists each `does` with what it `shows`:
      on a workspace's site, in its preview and in Main's preview. Whoever posted sees it and nobody
      else. It is not stored.
- [ ] An action that wraps nothing is untouched, in a workspace, in a preview and on the live site.
- [ ] Per decisions 1 to 3.
- [ ] No command: it is a function for site code. Story `728` adds the command that tries an action.
- [ ] Tests on SQLite and Postgres of each row of the table, and a browser test of the list.
- [ ] `docs/rendering.md`, `docs/writing-components.md` and the release notes, which say what
      changes in Main's preview for code that wraps.
