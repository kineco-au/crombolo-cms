# 726 — A developer wraps an action so that its writes through site and cart are intercepted

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L
**Depends on:** 725

## Story

As a developer, I want to wrap a whole action so that what it writes through Crombolo's own services
is intercepted off the live site, so that I do not have to wrap each call.

## Context

Stage two of the proposal [`actions-in-workspaces.md`](../../proposals/actions-in-workspaces.md),
accepted 2026-12-22. `interceptable(action)` is story `725`'s function given an action. On the live
site the action is unchanged. Anywhere else the `site` and `cart` it is handed list each write and
perform none, answering with a result of the right shape. Anything else in the action, a bare
`fetch` included, runs for real.

Two limits to say plainly in the docs: nothing an intercepted post did is kept, so the next step of
a registration, a checkout or a reset finds nothing to go on; and a read that costs or is counted is
not a write, and is not intercepted.

## Decisions

Decided (maintainer, 2026-12-22): one function, `interceptable`, for an operation and for an action.

Open, to be asked before building:

1. **Content** (the proposal's open decision 3): intercepted with every other write (proposed, so a
   test submission never merges); or written to the workspace's copy.
2. **The cart** (3): kept for the preview's visitor with only the checkout intercepted (proposed); or
   all of it intercepted.
3. **The site's own tables** ("Not yet covered", 4): a workspace has no copy of them and a query
   cannot be answered without running it. Left real unless the developer wraps the call (proposed);
   or run and rolled back.
4. **Signing a member in or out, and cookies** (5): performed as they are (proposed); or a sign-in
   after an intercepted registration answered as if it had worked.
5. **Email Crombolo itself sends** (6), such as a password reset: listed as its own line
   (proposed); or only as the call that caused it.
6. **An upload** (9): through `site`, intercepted and the file dropped (proposed).

## Acceptance criteria

- [ ] `interceptable(action)` leaves the action unchanged on the live site.
- [ ] Anywhere else, each write through `site` and `cart` is listed and not performed, and answers
      in its shape: a new page or member has a key, and a read by that key later in the same post
      finds it. Nothing is kept once the post is answered.
- [ ] A wrapped export is still an action to `<form action>`, `formAction`, `actionState()`, an
      island and the build's checks.
- [ ] What was intercepted is listed on the page, as in story `725`.
- [ ] Per decisions 1 to 6.
- [ ] No command of its own: story `728`'s command tries a wrapped action.
- [ ] Tests on SQLite and Postgres of each service's writes, intercepted and not, and of a read
      after an intercepted write.
- [ ] `docs/rendering.md`, `docs/writing-components.md`, with the two limits, and the release notes.
