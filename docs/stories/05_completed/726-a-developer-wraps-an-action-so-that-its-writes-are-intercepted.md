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

- [x] `interceptable(action)` leaves the action unchanged on the live site.
- [x] Anywhere else, each write through `site` and `cart` is made in the scratch store and listed
      on the page, as in story `725`. Nothing is written to the live tables or to the workspace.
- [x] A read by key through `site`, in the same post or a later one of the same visit, finds what
      the store holds; a member is found by e-mail or sign-in name too.
- [x] A page the store made, changed, unpublished or deleted is rendered at its address as the store
      has it, for that visit alone: a test changes a page in a wrapped action, opens it in the same
      visit and sees the change, and in another visit sees the page as it is.
- [x] Each write is checked as the real one is, and a refusal is the real one's.
- [x] Per decision 4, the cart really changes. A checkout is the shop's own page (`checkoutUrl`), so there is no order to keep: found while building, 2026-12-22; the maintainer chose to replace checkout off the live site: story `738`.
      there is no checkout to intercept: see Implementation.*
- [x] A store is one tester's visit's. Nobody else's visit sees it.
- [x] The store is a table of its own, so every node of a site answers a visit alike. Its
      migration names the release it ships in and is undone in every test rewind.
- [x] What a store holds is destroyed an hour after its last visit, at *Exit preview*, and when its
      workspace is merged or discarded. A test holds each.
- [x] A wrapped export is still an action to `<form action>`, `formAction`, `actionState()`, an
      island and the build's checks.
- [x] A job the action queues is listed and not queued.
- [x] No command of its own: story `728`'s command tries a wrapped action, and story `734`'s
      lists and clears a visit's records.
- [ ] Tests on SQLite and Postgres of each service's writes, intercepted and not, of a read in a
      later post, and of one visit not seeing another's.
- [x] `docs/rendering.md`, `docs/writing-components.md`, saying what a scratch store does not
      cover (lists and counts, the site's own tables, a read that costs or is counted), and the
      release notes with the migration.

## Implementation

Built on `story-726`. Postgres runs in CI.

- **The wrapper.** `interceptable(action)` (`packages/render/src/interceptable.ts`) answers a
  function with the action's name, marked (`isInterceptableAction`), wrapped once. On the live
  site or outside a request it calls the action; elsewhere it runs it in a scratch scope, which
  `inScratch()` reads. A workspace's own process marks each `site()` call it sends the node
  with `scratch` (`workspace-services.ts`), and the node answers it in the same scope.
- **The store.** `scratch_record` (migration 155, `AddScratchRecords`, 0.108.0,
  `packages/data/src/schema/scratch-records.ts`), one row per page or member, keyed by visit,
  workspace (`''` for Main's preview), kind and key, with the member's e-mail and sign-in name
  lowercased beside it, and `seen_at`. `packages/data/src/scratch-records.ts` reads, keeps,
  touches, clears and sweeps; a row whose `seen_at` is an hour old is not read.
- **The visit.** `packages/server/src/scratch.ts`: a signed session cookie, `crombolo-scratch`,
  set on the answer of the post that first keeps something (`within`, around both post paths in
  `server.ts`). Each request of the visit moves `seen_at` on, at most once a minute per node.
- **The writes.** `site-content.ts` and `site-members.ts` keep a page or member in the store when
  `inScratch()`, after checking it through check-only document operations (`checkOnly` in
  `packages/content/src/operations.ts`: everything up to the commit, which throws a
  `CheckedOnly` turned into success) or the member checks the live write makes. A checked publish
  is refused in the real publish's words (`publishBlocked` in `documents.ts`). The write is
  recorded with `recordIntercepted`, so the card lists it. `jobs.enqueue` lists the job and
  answers `scratch-<uuid>` (`core.ts`).
- **The pages.** `scratchRender` in `server.ts` runs first in `renderPageOnce`, only for a
  request carrying the cookie on a workspace's site or preview or in Main's preview; it finds the
  store's page by key path, by the live page's address, or by a made page's address beneath its
  parent (`scratch-pages.ts`), and draws it from a node of the store's values, in a workspace's
  process from the node sent with the render. Its answer is personal: never kept.
- **The ends.** Exit preview (`DELETE /preview`) clears the visit's rows and its cookie (the
  preview port's `exit` takes the request now); `onClosed` clears the workspace's on merge and
  discard; the jobs node sweeps every five minutes.
- **`site().members.register`** is new (the proposal's example uses it): live, it makes a member
  of the configured registration type, or `Member`, audited `Register`; a remote members service refuses
  it.

Deviations:

- **Decision 4's checkout is not built.** `cart()` has no order or checkout of its own: a
  checkout is the shop's (`checkoutUrl`), so there is no order to make in the store. The cart
  really changes, as decided. A scratch order waits on an order API.
- A workspace waiting for approval, or holding a staged change, does not refuse a scratch write,
  as it changes nothing there.
- A scratch page's render does not ask the page's public access rule, which the live page's
  render does: it is only drawn for a visit on a workspace's site or preview, or an editor's
  preview.
- A page's template reading `site().content.get` reads the live site's; only a wrapped action's
  reads look in the store.

Tests: `tests/interceptable-scratch.test.ts` (a site in a real process), `interceptable-action`,
`scratch-records`, `scratch-visits`, and the browser test `tests/browser/interceptable-scratch`.
