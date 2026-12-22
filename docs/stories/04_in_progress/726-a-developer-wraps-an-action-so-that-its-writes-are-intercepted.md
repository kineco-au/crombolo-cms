# 726 — A developer wraps an action so that its writes go to a scratch store off the live site

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L
**Depends on:** 725

## Story

As a developer, I want to wrap a whole action so that what it writes through Crombolo's own services
is kept apart from the site everywhere but the live site, so that I do not have to wrap each call
and a tester can still see what the action made.

## Context

Stage two of the proposal [`actions-in-workspaces.md`](../../proposals/actions-in-workspaces.md),
accepted 2026-12-22. `interceptable(action)` is story `725`'s function given an action. On the live
site the action is unchanged. Anywhere else the `site` and `cart` it is handed make each write in a
**scratch store**: kept apart from the live tables and from the workspace, tied to the tester's
visit, listed on the page, and destroyed when the visit ends. Anything else in the action, a bare
`fetch` included, runs for real.

The scratch store replaces "nothing is kept once the post is answered" (decided 2026-12-22): a
member a post registered is there for the next post to find. Story `733` builds the journeys on
it: signing in as such a member, the links in an intercepted email, uploads.

An action that is not wrapped is untouched by this story: on a workspace's site its page writes go
into the workspace (story `724`), and everything else is Main's, for real.

## Decisions

Taken 2026-12-22, each asked on its own:

1. **One function,** `interceptable`, for an operation and for an action.
2. **Pages: the developer chooses by wrapping.** A wrapped action's page writes go to the scratch
   store, everywhere off the live site. An unwrapped action's go into the workspace.
3. **A scratch store,** in place of answering in shape and forgetting: what a wrapped action
   writes off the live site is kept for the visit and then destroyed. Never real rows marked as
   temporary: nothing of it is in the live tables.
4. **The cart is the tester's own and really changes.** Placing the order is intercepted: the order
   is made in the scratch store, and payment and stock are not touched.
5. **The site's own tables are real unless wrapped.** A developer's SQL runs as written; a write
   to intercept is wrapped on its own with `interceptable('…', …)`.

6. **Each tester's own visit** has its own scratch store. Nobody else sees it.
7. **It lasts one hour without a visit.** *Exit preview*, and the workspace's merge or discard,
   end it at once.
8. **Reads by key and identity, and the page itself.** A read by key or address finds a scratch
   page; a member is found by key, e-mail or sign-in name. A page the visit's store made, changed,
   unpublished or deleted is rendered as the store has it, for that visit alone, at its address:
   changed it shows the change, made and published it is there, unpublished or deleted it is not
   found (decided 2026-12-22, after an example of a listing marked sold). Lists, counts, navigation,
   search and named queries answer the live site's alone.
9. **A job a wrapped action queues is listed, not queued.**
10. **The real checks run:** an intercepted write is checked as the real one is, and an e-mail is
    refused if a real member or the tester's own scratch member holds it.
11. **The back office lists a tester's own records** on the workspace's page: story `734`.

## Acceptance criteria

- [ ] `interceptable(action)` leaves the action unchanged on the live site.
- [ ] Anywhere else, each write through `site` and `cart` is made in the scratch store and listed
      on the page, as in story `725`. Nothing is written to the live tables or to the workspace.
- [ ] A read by key through `site`, in the same post or a later one of the same visit, finds what
      the store holds; a member is found by e-mail or sign-in name too.
- [ ] A page the store made, changed, unpublished or deleted is rendered at its address as the store
      has it, for that visit alone: a test changes a page in a wrapped action, opens it in the same
      visit and sees the change, and in another visit sees the page as it is.
- [ ] Each write is checked as the real one is, and a refusal is the real one's.
- [ ] Per decision 4, the cart changes and a checkout makes a scratch order.
- [ ] A store is one tester's visit's. Nobody else's visit sees it.
- [ ] The store is a table of its own, so every node of a site answers a visit alike. Its
      migration names the release it ships in and is undone in every test rewind.
- [ ] What a store holds is destroyed an hour after its last visit, at *Exit preview*, and when its
      workspace is merged or discarded. A test holds each.
- [ ] A wrapped export is still an action to `<form action>`, `formAction`, `actionState()`, an
      island and the build's checks.
- [ ] A job the action queues is listed and not queued.
- [ ] No command of its own: story `728`'s command tries a wrapped action, and story `734`'s
      lists and clears a visit's records.
- [ ] Tests on SQLite and Postgres of each service's writes, intercepted and not, of a read in a
      later post, and of one visit not seeing another's.
- [ ] `docs/rendering.md`, `docs/writing-components.md`, saying what a scratch store does not
      cover (lists and counts, the site's own tables, a read that costs or is counted), and the
      release notes with the migration.
