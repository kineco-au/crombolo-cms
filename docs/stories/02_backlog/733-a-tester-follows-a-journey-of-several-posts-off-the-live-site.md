# 733 — A tester follows a journey of several posts off the live site

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 726

## Story

As someone trying a site's forms in a preview, I want to register, sign in, reset a password and
check out as the member I just made, so that I can try the whole journey without making anything
on the live site.

## Context

From the proposal [`actions-in-workspaces.md`](../../proposals/actions-in-workspaces.md), "Not yet
covered" 5, 7 and 9, settled 2026-12-22 by the scratch store of story `726`: what a wrapped action
writes off the live site is kept for the tester's visit and then destroyed. This story makes the
steps that follow such a write work on what the store holds.

## Decisions

Decided (maintainer, 2026-12-22): a scratch store, never real rows marked as temporary.

Open, to be asked before building:

1. **A link in an intercepted e-mail** (a password reset, a confirmation): shown on the
   "Intercepted, not performed" card, to follow (proposed); or the e-mail as it would look, opened
   from the card.
2. **A developer's own operation:** `whenIntercepted` is handed the visit's scratch, to keep and
   read what it likes (proposed); or nothing, and its answers are made up each time.
3. **A scratch member handed to something real:** a key the store made, given to an unwrapped
   write or a queued job, is refused, naming it (proposed); or let through.

## Design

The card gains a link. "After a post, the page lists what was intercepted", on the board "Story
645: server actions in the back office", to be redrawn with it and approved before building.

## Acceptance criteria

- [ ] A wrapped action signing in a member the store holds starts a session for that member, for
      this visit alone: `member` in a page's and an action's context is the scratch member, and
      pages only members see open.
- [ ] Signing in a member the live site has is real, as today. Signing out ends either.
- [ ] A scratch member's session ends with the store, and is never a session on the live site.
- [ ] A password reset, an e-mail confirmation and a change of details work for a scratch member:
      their tokens are the store's.
- [ ] Per decision 1, what the card shows of an intercepted e-mail's link.
- [ ] An upload a wrapped action takes is kept with the store and shown where the page shows it,
      and is destroyed with it. It is never in the media library.
- [ ] Per decision 2, what a developer's own operation is handed.
- [ ] Per decision 3, what a scratch key given to something real answers.
- [ ] No command: a journey is followed in a browser. Story `728`'s command tries one action.
- [ ] Tests on SQLite and Postgres of a registration, sign-in, reset and checkout in one visit, of
      a second visit seeing none of it, and of the store's end.
- [ ] A browser test of the journey on a workspace's site.
- [ ] `docs/rendering.md`, `docs/writing-components.md`, `docs/workspaces.md` and the release notes.
