# 649 — An action in a worker reaches the site through the server

**Epic:** R — Architecture and reliability · **Priority:** could · **Size:** L · **Release:** after 1.0
**Depends on:** 644

## Story

As a site's developer, I want an action run in a worker to use `site()`, cookies, headers, the member
and `redirect()` exactly as it does today, so that moving actions into a worker changes none of my
code.

## Context

From the proposal [`actions-in-workers.md`](../../proposals/actions-in-workers.md), accepted
2026-12-18 for after 1.0. A worker shares no objects with the server's main thread. Rather than a data
layer in each worker, with its own connections, an empty cache and the in-memory guards against two
edits at once bypassed, the worker holds none: each `site()` call is a message to the main thread,
which runs it there, under its locks and transactions, as the person or member the post is for. Story
`648` runs actions in the worker this makes possible.

## Decisions

Open, to be asked before building (the proposal's open decision 3):

1. **Per-query cost:** `site()` calls one by one, or a batch form as well for an action that reads many
   things?

## Acceptance criteria

- [ ] `site()` in a worker offers everything it offers in the main thread, each call run in the main
      thread and answered as plain data; reads use the main thread's caches, writes its locks and
      transactions.
- [ ] The post's context goes in with each call: the form (files included), cookies, headers, the
      member, the page it came from; what the action sets comes back: cookies, headers, a redirect, an
      `Outcome`, a value.
- [ ] The post's time limit and signal reach the worker; an action aborted in the main thread stops
      there too.
- [ ] An error comes back with its kind and message, its stack mapped to the file someone can open.
- [ ] Per decision 1, a batch form if decided.
- [ ] The same suite of action tests passes with actions in the main thread and in a worker.
- [ ] The bridge's cost per call is measured and written in `docs/rendering.md`.
