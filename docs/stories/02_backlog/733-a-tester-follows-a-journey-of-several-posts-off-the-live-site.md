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

Taken 2026-12-22, each asked on its own:

1. **A scratch store,** never real rows marked as temporary (story `726`).
2. **An intercepted e-mail is seen as it would look.** Its line on the "Intercepted, not
   performed" card offers *See the email*, which opens it beside the page, rendered from its
   template, with its links working.
3. **A developer's own wrapped operation is handed the visit's scratch:** `whenIntercepted({
   scratch, … })` gets `put`, `get` and `list` by kind, kept for the visit and destroyed with it.
   Its records show on story `734`'s *Temporary records* tab under the developer's kind.
4. **A write to a scratch record goes to the scratch store,** wrapped or not: an update or delete
   of a member, page or order the store holds changes it there, since it exists nowhere else.
5. **A real record referring to a scratch one is refused,** naming it: a write through Crombolo's
   own services that would point at a scratch record, and a job queued with one's key. The
   developer's own SQL cannot be checked, and the docs say so.

Chosen as defaults, to be confirmed with the plan: the panel shows an e-mail's HTML alone; an
e-mail a developer sends through their own wrapped operation has no panel, the card showing what
its `shows` gives; the refusal reads "Ada is a temporary record and can't be saved outside this
preview."

## Design

"An intercepted email can be seen" and "The email as it would look", on the board "Story 645:
server actions in the back office" (https://claude.ai/artifact/RpLqH6Hy5e7nebncCjUi3Q), to be
approved before building.

## Acceptance criteria

- [ ] A wrapped action signing in a member the store holds starts a session for that member, for
      this visit alone: `member` in a page's and an action's context is the scratch member, and
      pages only members see open.
- [ ] Signing in a member the live site has is real, as today. Signing out ends either.
- [ ] A scratch member's session ends with the store, and is never a session on the live site.
- [ ] A password reset, an e-mail confirmation and a change of details work for a scratch member:
      their tokens are the store's.
- [ ] An intercepted e-mail Crombolo would send is rendered from its template and kept with the
      store; *See the email* opens it beside the page with its From, To and Subject, its links
      working. Closing it leaves the page as it was.
- [ ] An upload a wrapped action takes is kept with the store and shown where the page shows it,
      and is destroyed with it. It is never in the media library.
- [ ] `whenIntercepted` is handed the visit's scratch, with `put`, `get` and `list` by kind,
      typed.
- [ ] An unwrapped action's update or delete of a scratch record changes it in the store, and a
      test creates a member in a wrapped action and updates it in an unwrapped one.
- [ ] A real record referring to a scratch one, and a job queued with one's key, are refused,
      naming the record.
- [ ] No command: a journey is followed in a browser. Story `728`'s command tries one action.
- [ ] Tests on SQLite and Postgres of a registration, sign-in, reset and checkout in one visit, of
      a second visit seeing none of it, and of the store's end.
- [ ] A browser test of the journey on a workspace's site.
- [ ] `docs/rendering.md`, `docs/writing-components.md`, `docs/workspaces.md` and the release notes.
