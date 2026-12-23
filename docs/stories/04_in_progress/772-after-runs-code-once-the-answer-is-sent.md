# 772 — `after()` runs code once the answer is sent

**Epic:** O — Building a site · **Priority:** should · **Size:** M · **Release:** 0.110.0
**Depends on:** — · **Ships with:** 767–773, in one release

## Story

As a developer, I want to run a few lines once a visitor has their answer, so that work they need
not wait for does not slow them, and does not need a background job.

## Context

From the proposal [`routes-in-components.md`](../../proposals/routes-in-components.md), accepted
2026-12-23, "After the answer is sent", asked for by the maintainer. Code after `await next()` in a
middleware runs once the page is drawn, but the visitor waits for it and it spends the chain's time.
A background job keeps nobody waiting, but needs a module, an entry in the config and a payload that
can be stored. Next.js has `after()` for what lies between.

```ts
import { after } from '@crombolo/crombolo/server'
import type { Middleware } from '@crombolo/crombolo/middleware'

export const countViews: Middleware = async (_request, next, { page }) => {
  const answer = await next()
  if (page && answer.status === 200) after(() => views.add(page.key))
  return answer
}
```

A route's `signal` already says when its answer has been sent (story `224`).

## Decisions

Taken 2026-12-23, and told to the maintainer.

1. **Where it can be called:** a middleware, a route handler and an action. Anywhere else it throws,
   saying so. Not in a page's template: a page a browser or a CDN has kept is not drawn again, so
   what a template asked for would run for some visitors and not others.
2. **It runs whatever the answer was,** once its body has been sent, failed or been cancelled, in the
   order asked for. Code that should run only for a success looks at the answer first.
3. **It is not a job.** It runs once, on the server that answered, and is never tried again. What must
   happen, an e-mail or an order, is a job. Having `after()` queue a job was considered and
   declined: a function cannot be stored.
4. **Work that is lost is logged and counted.** One that throws, overruns, is dropped or is cut off as
   the server stops is a line in the log with the request's reference, and a count the site's status
   shows.
5. **Limits:** ten seconds each, as a route has, and a limit on how many may wait at once, past which
   the oldest are dropped. Both can be set: 10,000 ms, and 1,000 waiting on each server. One request's
   run one after another, and different requests' side by side; only one not yet started is dropped.
6. **A stopping server waits up to five seconds for them** (asked, 2026-12-23), half of the ten a stop has
   in all, so that its jobs and the database keep their share. An ordinary stop closes connections at
   once, so there is no time given to a request to match. No wait, and a setting, were offered and not
   chosen.
7. **An e-mail may be sent, and an extension called, from inside one** (asked, 2026-12-23): queued as a
   job once the code finishes, as from an action, and not at all where it throws, overruns or is cut
   off. Refusing it was offered and not chosen.

## Acceptance criteria

- [x] `after(run)`, from `@crombolo/crombolo/server`, called in a middleware, a route handler or an
      action, runs `run` once the answer has been sent, failed or been cancelled, and not before:
      the visitor's answer does not wait for it, and it spends none of the middleware's or the
      route's time.
- [x] Several asked for by one request run in the order asked. It runs whatever the answer's status.
- [x] Called with no request, in a template or in a job, it throws, saying where it may be called.
- [x] Inside it `site()` is the request's: the same visitor, and the same workspace or preview. What
      is wrapped in `interceptable` is intercepted there as in the request, and logged; nothing it
      intercepts is listed on a page.
- [x] It can set no cookie and no header: trying says the answer has gone.
- [x] One that throws is logged with the request's reference and stops nothing else. One that runs
      past its time limit is cut off, its `signal` aborted, and logged.
- [x] Past the limit on how many may wait, the oldest are dropped, and the log says how many.
- [x] A server that stops lets those waiting run for up to five seconds, before its database closes,
      then logs and counts what it cut off. The stop still ends within its ten seconds.
- [x] An e-mail sent or an extension called inside it is queued when the code finishes, and is retried as
      any other. Nothing is queued where the code throws, overruns or is cut off.
- [x] The site's status shows how many were lost since the server started, and
      `crombolo status -o json` has the count.
- [x] `CROMBOLO_AFTER_TIMEOUT_MS` and `CROMBOLO_AFTER_LIMIT` set the limits, are in
      `docs/configuration.md` and are listed by `tests/settings-list.test.ts`.
- [x] `docs/rendering.md` and `docs/actions.md`: what it is for, that it is not a job, what is lost
      when a server stops, and that what must be sent is sent from the action or the route itself. The release notes.
- [ ] Tests on SQLite and Postgres. SQLite has passed; Postgres is CI's, at the push.

## Implementation

- **What the site calls** is `packages/render/src/after.ts`: `after()` hands its function to the port in scope,
  and throws in a template or where there is none. `packages/common/src/answered.ts` is the mark
  `setCookie()`, `withCookie()`, `NextResponse`'s cookies and the cart refuse by.
- **The line** is `Afters` in `packages/server/src/after.ts`, one for each server. The site's `fetch` is wrapped in
  `answering()`, which passes the body through a stream only where something was asked for, or a route answered a
  `Response` of its own, whose body may still ask. It keeps the order, the time, the limit, the count and the stop.
- **Who may call it** is whoever runs within `askingAfter()`: the middleware chain, a route's handler, an
  action, and an action being tried by `intercept()`.
- **In a workspace's process** (`workspace-afters.ts`) the function stays where it was given, and its
  place in line is the node's: `within()` and `run()` in the process, `childAfters()` on the node.
- **The count** is a row for each server in `key_value` (`packages/data/src/after-standing.ts`), so no migration;
  `crombolo status` and the Servers status check read it.

Taken as defaults:

- `after()` inside `after()` is allowed: it joins the end of its request's line, and counts towards the limit.
- `run` is given `{ signal }`, its own.
- In a middleware's, `site()`, `cookies()` and `headers()` work though the middleware itself has only its
  `context`, and what it writes is audited as `middleware GET /path`. A bundle's route may send nothing there, as in
  the route.
- `0` is no limit, for both settings.
- Dropped work is one line of the log with how many and their references, a hundred named at most.
- A request's lines in the log and its error page share one reference.
- An answer something waits for is sent in chunks, with no `Content-Length`; any other is untouched.
- The five seconds run beside the jobs' own ten, not before them, so the stop still ends within its ten.
- The status leaves out a server that has lost none.

Tests: `tests/after.test.ts`, `tests/workspace-afters.test.ts`, and one in `tests/intercept.test.ts`.
