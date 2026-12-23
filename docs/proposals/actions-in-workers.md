# Server actions: run in a worker of their own, swapped when they change

**Status:** accepted for after 1.0, stories `647`–`649` · **Date:** 2026-12-18

[`actions-in-workspaces.md`](actions-in-workspaces.md) would have replaced this with a sandbox. It was
rewritten without one on 2026-12-22 and leaves this as its open decision 9: do not start `647`–`649`
until that is settled. On 2026-12-23 the maintainer put all three in the backlog, on hold until after 1.0.

Run a site's server actions in a Bun worker rather than in the server's main thread: two slots, one
serving and one free. When the actions change, the new code starts in the free slot, takes the posts,
and the old worker is stopped once its posts are done, so the code it ran is really gone. Builds on
[`actions-in-components.md`](actions-in-components.md), which loads actions with each views snapshot.

## The problem

JavaScript cannot unload a module. Each views snapshot is imported beside the ones before it, and the
old ones stay in memory until the process exits; the generation limit
(`CROMBOLO_COMPONENTS_GENERATION_LIMIT`, 250) bounds it, and a node at the limit keeps the views it has
until it restarts ([`rendering.md`](../rendering.md)).

For templates that costs memory alone. A template draws a page and is done. An action is different:
code at the top of its module runs again with every snapshot, whatever changed, and the copy before it
stays loaded. A connection pool, a timer, a listener or an in-memory counter made there leaks, doubles
or resets each time anyone saves a template. `actions-in-components.md`, open decision 4, answers it
with a rule: an action module starts nothing when imported and keeps nothing between calls. A rule is
only as good as the site's developer, and nothing stops old code running.

A worker can be stopped, and stopping it frees everything it held.

## The proposal

**Two slots.**

- A server holds at most two action workers: the one serving, and, while the actions change, the one
  that replaces it. Normally one runs.
- A new worker is started when an action module changes, or a file one imports does, from the back
  office, a deploy, a bundle or a change. A template saved alone starts none: the snapshot knows each
  action module's imports and compares their hashes.
- The new worker loads the actions and runs the checks made at boot today (an export that is not a
  function, two actions on one id). One that fails to load or fails a check is stopped, the old one
  goes on serving, and the error reaches whoever made the change, as a template that does not compile
  does.
- Once it is ready, new posts go to it. The old worker finishes the posts it holds and is stopped.
  Every post already has a time limit (`CROMBOLO_ROUTE_TIMEOUT_MS`, 10 seconds), so a swap is done
  within it.
- A change that arrives during a swap waits until the old worker is gone. Only the newest waits: a
  later change replaces it.

**What the action reaches, sent to the main thread.**

- The worker holds no database connection and no copy of the data layer. `site()` in a worker is a
  client: each call is a message to the main thread, which runs it there, under its locks, in its
  transactions, against its caches, as the person or member the post is for, and answers with plain
  data. One data layer, one set of locks, one cache.
- The post's context goes in with the call: the form (files included, which can be copied to a
  worker), the cookies and headers, the member, the page it came from. What the action sets goes back
  with the answer: cookies, headers, a redirect, an `Outcome`, a value.
- The time limit and the signal: the main thread aborts the call at the limit and tells the worker,
  whose `signal` fires as it does today.
- Errors come back as data, their stack mapped to the file someone can open as `Renderer.inSource`
  maps a render's.
- The action's code is unchanged: `cookies()`, `headers()`, `site()`, `redirect()` and `actionState`
  work as they do, from the worker's side of the bridge.

**What a worker may hold.** State made in an action module lives as long as its worker:
until the actions next change, or the server restarts. Two exist at most, and both only during a swap.

**Templates stay where they are.** Rendering a page stays in the main thread, from the snapshot, as
now. A page and the action it posts to come from the same change, though not always the same moment: a
visitor whose page came before a swap posts to the new code. Actions should refuse input they do not
expect, and the docs say so.

**Health and the log.** `/health` and `crombolo status` name the worker serving, its version, and a
swap in progress or refused. A worker that dies is started again from the same code, once; a second
death in a minute leaves actions answering 503 and says why.

## Alternatives considered

- **The rule alone** (`actions-in-components.md`, decision 4): no worker; action modules keep no state.
  Cheap, and fine for well-behaved sites; old code still runs until a restart, and nothing enforces it.
- **The rule and a `dispose()` hook:** a module may export `dispose()`, called when its generation is
  retired, to close what it opened. Stops what keeps running, frees no memory, relies on the developer.
- **A worker per generation:** no limit on how many run, each a JavaScript engine of its own; slow
  posts keep several alive. The two slots are this with a ceiling.
- **A data layer in each worker:** its own connections rather than calls to the main thread. Faster
  per query; more connections on Postgres, more writers on SQLite, an empty cache per worker, and the
  in-memory guards against two edits at once (such as "Someone else is changing this content right
  now") bypassed. Declined.
- **Restart the server when actions change:** the only unloading of the main thread. Fine on a hosted
  platform with rolling restarts; a gap on a server run alone.
- **Deleting the module from Bun's loader registry:** not standard, and does not free a module a timer
  or closure still holds, which is the case that matters.

## Pros and cons

For:

- Old action code is really gone, timers and connections with it, within one post time limit of a
  change.
- Memory has a ceiling: one worker, two during a swap; actions leave the generation limit.
- A crashing or runaway action takes its worker down, not the server; a worker can have a memory cap.
- An action module may keep a pool or a cache for as long as its worker runs, which story `644`
  (no shared place in 1.0) does not allow.
- The action's code does not change.

Against:

- Every `site()` call is a message there and back: slower per query than in the main thread. An action
  making hundreds of queries feels it.
- The bridge is real work: a client for everything `site()` offers, the request's context in and out,
  errors, the signal, tracing, and tests for each.
- Two ways of running site code: templates in the main thread, actions in a worker. Each feature that
  touches both (context, errors, time limits, tracing) is built for each.
- A worker is a JavaScript engine of its own: tens of megabytes and tens of milliseconds to start, and
  `@crombolo/crombolo` loaded again in it.
- Bun's `Worker` is marked experimental. That stopping one frees its memory, and that one stopped with
  work pending is clean, needs a soak test before anything relies on it.
- Posts from a page rendered before a swap reach the new code, and several nodes swap at slightly
  different moments. The slots do not change that.

## Recommendation

Not for 1.0. Ship `actions-in-components.md` with its rule and a `dispose()` hook, which nothing here
would break: a site written to the rule runs unchanged in a worker. Take this up when a site outgrows
the rule, or when Bun's workers are no longer experimental, whichever is first; the soak test can be
written sooner, to know.

## Open decisions

1. **When:** after 1.0 as above, or for 1.0 beside `actions-in-components.md`? Decided 2026-12-18:
   after 1.0.
2. **Imports that start a swap:** the action modules and everything they import from the site, or the
   action modules alone?
3. **Per-query cost:** `site()` calls one by one, or a batch form for an action that reads many
   things?
4. **A worker's memory cap:** set by the site, or fixed (as an extension's process has 256 MB)?
5. **On a dead worker:** start it again once, as above, or leave actions down until a person acts?

## Outline of the work

1. The worker host: two slots, the swap, the wait for posts in progress, the newest change waiting,
   the restart on a crash, `/health` and `crombolo status`.
2. Knowing which changes start a worker: each action module's imports, from the snapshot.
3. The bridge: `site()` as a client of the main thread, the post's context in and out, `Outcome`,
   `redirect()`, cookies, errors mapped to their files, the signal and the time limit.
4. The soak test: swaps under load, memory after many swaps, a worker stopped mid-post.
5. `docs/rendering.md` ("Server actions"), `docs/writing-components.md`, the operations guide.
