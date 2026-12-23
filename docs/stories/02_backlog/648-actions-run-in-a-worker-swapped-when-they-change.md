# 648 — Server actions run in a worker, swapped when they change

**Epic:** R — Architecture and reliability · **Priority:** could · **Size:** L · **Release:** after 1.0
**Depends on:** 644, 647, 649

## Story

As a site's developer, I want my server actions run in a worker that is replaced when they change, so
that old action code is really gone, with its timers and connections, and a runaway action cannot take
the server down.

## Context

From the proposal [`actions-in-workers.md`](../../proposals/actions-in-workers.md), accepted
2026-12-18 for after 1.0. Story `644` loads actions with each views snapshot; JavaScript cannot unload
a module, so each snapshot's copy stays loaded beside the last, and `644`'s rule (an action module
keeps no state at module level) is only as good as the developer. A stopped worker frees everything it
held. Story `649` is the bridge an action in a worker reaches the site through; `647` measures that
stopping a worker frees it.

## Decisions

Open, to be asked one at a time before building (the proposal's open decisions 2, 4 and 5):

1. **Imports that start a swap:** the action modules and everything they import from the site, or the
   action modules alone?
2. **A worker's memory cap:** set by the site, or fixed, as an extension's process has 256 MB?
3. **On a dead worker:** started again once, then actions answer 503 saying why, or left down until a
   person acts?

## Acceptance criteria

- [ ] A server holds at most two action workers: the one serving, and one replacing it during a swap.
- [ ] A change to an action module, or to a file one imports per decision 1, from the back office, a
      deploy, a bundle or a change, starts a new worker; a template saved alone starts none.
- [ ] The new worker loads the actions and runs the snapshot's checks; one that fails is stopped, the
      old one serves on, and the error reaches whoever made the change.
- [ ] Once ready it takes every new post; the old worker finishes its posts and is stopped, within one
      post time limit.
- [ ] A change arriving during a swap waits until the old worker has gone; only the newest waits.
- [ ] Per decision 2, a worker has a memory cap; per decision 3, what follows its death.
- [ ] State in an action module lasts as long as its worker; `dispose()` (story `644`) is
      called before a worker is stopped.
- [ ] `/health` and `crombolo status` name the worker serving, its version, and a swap in progress or
      refused.
- [ ] Tests on SQLite and Postgres: a swap under posts, a failing new version kept out, a change during
      a swap, a timer in an old version stopped, a dead worker, the health report.
- [ ] `docs/rendering.md` ("Server actions"), `docs/writing-components.md`, `docs/operations.md` and the
      release notes.
