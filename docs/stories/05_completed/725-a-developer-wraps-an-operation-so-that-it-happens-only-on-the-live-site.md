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

- [x] `interceptable(does, run, options?)` from `@crombolo/crombolo/server`: on the live site it
      calls `run` and returns what it returns; anywhere else it does not call `run`, and returns
      `options.whenIntercepted({ preview, workspace })`.
- [x] The types require `whenIntercepted` when `run` returns a value.
- [x] It reads where it is from the request, so one in a helper makes every action that calls the
      helper safe, with no change to them.
- [x] After a post where something was intercepted, the page lists each `does` with what it `shows`:
      on a workspace's site, in its preview and in Main's preview. Whoever posted sees it and nobody
      else. It is not stored.
- [x] An action that wraps nothing is untouched, in a workspace, in a preview and on the live site.
- [x] An operation wrapped in a route handler, middleware or a content event set off by a request is
      intercepted as one in an action is, and a test holds each.
- [x] A job queued by a post carries its `preview` and `workspace` (a migration, its `release`
      0.108.0, undone in every test rewind), and its wrapped operation is intercepted and logged; one
      queued on the live site, or by nothing, performs.
- [x] One info line per intercepted operation, holding nothing of what it `shows`.
- [x] No command: it is a function for site code. Story `728` adds the command that tries an action.
- [ ] Tests on SQLite and Postgres of each row of the table, and a browser test of the list.
- [x] `docs/rendering.md`, `docs/writing-components.md` and the release notes, which say what
      changes in Main's preview for code that wraps.

## Implementation

- **`interceptable`** (`packages/render/src/interceptable.ts`, exported from
  `@crombolo/crombolo/server` with `InterceptableOptions`, `InterceptableAnswering` and
  `InterceptablePlace`). Where code is running is an `AsyncLocalStorage` of its own, kept on
  `globalThis` as the render scope is, holding the place (`InterceptPlace`, `@crombolo/common`
  `intercepted.ts`), the list so far and who hears of each. With no scope, or the live site's
  place, it awaits `run`; elsewhere it records `{ does, shows }` (`showsText`: text as it is,
  anything else as JSON) and answers `whenIntercepted({ preview, workspace })`, or `undefined`.
  It always answers a promise. `OptionsFor<Awaited<T>>` makes the options, and in them
  `whenIntercepted`, required where `run` answers anything but `void`.
- **Who sets the place** (`packages/server/src/intercepted.ts`, `interceptIn`): the routes'
  pipeline around every handler (`routes.ts`): an action's from its signed field, passed as
  `place` by `postToAction`; a site route's from `requestPlace` in `server.ts` (the workspace
  whose site serves the request, by name, and `preview` for its preview or an editor's preview
  cookie, as middleware reads it); a bundle's and a staff screen's route the live site. The
  middleware chain around each stage (`inMiddleware`), crombolo's own handling inside it put back
  outside (`outsideInterception`), so a route inside it has its own. A workspace's process runs
  its action under the place the post carried (`workspace-render-child.ts`) and hands back what it
  intercepted; the node logs and lists it as the post's (`recordIntercepted` in `inProcess`).
- **Page renders** (`renderAt` in `server.ts`): every page, Main's preview and a workspace's site
  and preview included, and each deferred part, renders inside `interceptIn` at
  `requestPlace`, `from` `the page <path>` or `the deferred part <module>`. A workspace's own
  templates render in its process: `inProcess` (`workspace-processes.ts`) sends the place with
  `ChildRender` (`place`), the child renders inside `interceptionScope` and answers
  `intercepted` beside the page, and the node records it as the page's. A page whose render
  intercepted anything is answered `private, no-store` before it reaches `cacheable` or the
  remembered ETags; `answerIntercepted` puts the card in it, or the cookie on a redirect. A card
  already in the page, from a post's cookie, takes the page's operations too (`cardIn`). The live
  site's renders are unchanged: nothing is intercepted there, so nothing is added.
- **Decision 2, jobs.** Migration 154 `AddJobPlaces` (release 0.108.0) adds `job.preview` and
  `job.workspace`. `createJobRunner` reads the place where a job is queued (a request's, or the
  running job's for one it queues), stores it off the live site only, and runs every job inside
  its own place, `placeOfJob`, the live site's when it has none, so a job a wake starts inside a
  request never takes that request's. A schedule's is the live site's whatever runs it. A content
  event raised by a write off the live site carries the place in its webhook facts
  (`content-events.ts`, `placeOfWrite`), the site's delivery keeps it (`siteEventOf`,
  `SiteEventDelivery`), and `core.ts` queues the handler's job there; with none, the live site.
- **Decision 3, the log.** `interceptIn`'s recorder logs each at info in `crombolo.intercepted`:
  `Intercepted "{does}" in {place}, from {from}`, the place in words (`placeWords`) and `from`
  the action, `the route POST /path`, `the middleware`, `the job <name>`, or `the handler for
  <event>`. Never `shows`.
- **The card** (`interceptedCard`, `@crombolo/common`): a `<dialog open>` with its own `<style>`,
  "Intercepted, not performed" on `#e8d5c6` in `#54321f`, white, 10px radius, bottom right,
  each `does` with its `shows`, closed by a `<form method="dialog">` button with no script. A
  request that intercepted something and answers with a redirect sets `crombolo-intercepted`,
  signed with the form key (`writeSignedFlash`, a minute, HttpOnly; at most 20, trimmed to what
  each does when it would not fit); one answering with a page has the card in it
  (`answerIntercepted`). The next GET page reads the cookie, draws the card before `</body>`,
  makes the page private and expires the cookie (`withInterceptedList` in `server.ts`). An
  island's call is answered with `intercepted` beside its result and `callAction` shows the card
  (`showIntercepted`).
- **Deviations.** `interceptable` always answers a promise, even for a `run` that is not async,
  so one code path holds for both. An island's call that answers with a redirect navigates
  before its card can show.
- **New words.** "Intercepted, not performed", "Close".
- **Tests** (SQLite: the full suite 8035 pass, 30 skip, 0 fail; the integration suite 157 pass,
  2 skip; the browser test alone. Postgres not run here). `tests/interceptable.test.ts`: each row of the table, outside any request, through
  awaits and side by side, the types (`@ts-expect-error`), `shows`, the log line without what it
  shows, the card, the cookie. `tests/interceptable-posts.test.ts` (a real process): an action on
  the live site, in Main's preview, on a workspace's site run as Main's and in its own process,
  in its preview; one that wraps nothing; the page after a post on a workspace's site and in
  Main's preview, to the poster only and once; a route handler, middleware and a content event
  a post from Main's preview set off; jobs queued from a workspace and its preview, on the live
  site and by nothing. `tests/interceptable-jobs.test.ts`: the runner's places, a job a job
  queues, a schedule, a run inside a request. `tests/job-places-migration.test.ts`: migration
  154. `tests/interceptable-pages.test.ts` (a real process): a template wrapping an operation on
  the live site (performed, the page shared as before), in Main's preview, on a workspace's site
  rendered by Main's template and in its own process, and in its preview (intercepted, the card
  in the page, `private, no-store`, no ETag, logged as the page). Every rewind undoes 154
  (`JOB_PLACES_REWIND`, `undoJobPlaces`). Browser: `tests/browser/interceptable.browser.ts`, the
  card after a post on a workspace's site, and on a page whose template wraps an operation.
