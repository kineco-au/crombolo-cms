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

Taken 2026-12-22, each asked on its own:

1. **Wherever there is a request:** an action, a route handler, middleware, and a content event set
   off by a request may wrap an operation, and it is intercepted where that request was made.
2. **A job takes the place of the post that queued it:** it is queued with that post's `preview`
   and `workspace`, and a wrapped operation in it is intercepted as it would have been in the post.
   A job with no post behind it, and any operation with no request and no job, performs.
3. **Every intercepted operation is logged at info,** naming the workspace or the preview, the
   action or job, and what it `does`, never what it `shows`.

Defaults, from the plan: the card closes with its own button and is gone on the next page; `shows`
is shown as text, or as JSON when it is an object.

## Design

Approved 2026-12-22, with the heading "Intercepted, not performed": "After a post, the page lists
what was intercepted", on the board "Story 645: server actions in the back office"
(https://claude.ai/artifact/RpLqH6Hy5e7nebncCjUi3Q).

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
- [ ] An operation wrapped in a route handler, middleware or a content event set off by a request is
      intercepted as one in an action is, and a test holds each.
- [ ] A job queued by a post carries its `preview` and `workspace` (a migration, its `release`
      0.108.0, undone in every test rewind), and its wrapped operation is intercepted and logged; one
      queued on the live site, or by nothing, performs.
- [ ] One info line per intercepted operation, holding nothing of what it `shows`.
- [ ] No command: it is a function for site code. Story `728` adds the command that tries an action.
- [ ] Tests on SQLite and Postgres of each row of the table, and a browser test of the list.
- [ ] `docs/rendering.md`, `docs/writing-components.md` and the release notes, which say what
      changes in Main's preview for code that wraps.
