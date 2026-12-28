# 945 — Publishing on a large site doesn’t wait for the whole site

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor of a large site, I want a page to publish as soon as it is saved, so that I don’t wait while the whole site is read again.

## Context

Asked for by the maintainer, 2026-12-28, after the weekly benchmark of 100,000 pages in three languages failed on 2026-12-20 and 2026-12-27.
Worked out from the logs of five runs and the code; not yet reproduced.

**The fault.** A publish asks for every address of the page and those below it before it writes, and again after (`capture` and `commit` in
`packages/server/src/redirects.ts`), so that an address that changed redirects. Each waits for a published cache that holds every change so far, and a
publish drops that cache. So a publish waits while the whole site is read, though most change no address. In the benchmark a rebuild takes 5 to 7 s on
Postgres and 16 to 32 s on SQLite, and a publish 15 to 25 s. Visitors don’t wait: they are answered from the pages before the change.

**Why the benchmark passed until then.** It never looks at what a publish answers. Its sign-in ended after 20 minutes, inside the step that publishes
every ten seconds, and the publishes after that were refused at once: its burst of 1,000 took 58 s, the length of its own pauses. Since `277` a
sign-in lasts 80 minutes and is renewed by use, so every publish is done, and the step needs 25 to 35 minutes of the 20 it has.

**Also in those logs:** the memory a rebuild takes at its peak went from about 555 MB to between 720 and 850 MB between 2026-12-13 and 2026-12-20, within its
budget, cause not found. *cache memory* reads about 0 MB in every run, so it measures nothing.

## Plan

1. **The benchmark first:** every answer checked, a budget for how long a publish takes, and *cache memory* measured from before the cache is built. It then fails for the right reason.
2. **A publish asks the database whether an address can change:** the name and the address field in each language it publishes, against what is live.
   Where none differs, nothing is read from the cache. Where one does, it is as today, as is a move, a sort and a restore.
3. **The same for several pages at once,** which today asks once for each page.
4. **The memory’s rise:** the commits between the two runs tried by halves on the medium size, then fixed, or its reason written here.
5. The large size run once by hand on both databases, its numbers in `docs/performance.md`.

A page renamed on a very large site still waits for a rebuild, as its old addresses have to redirect at once.

## Acceptance criteria

- [ ] A test shows the fault first: a publish that changes no address reads nothing from the published cache.
- [ ] A publish that changes a name or the address field still redirects every old address, of the page and of those below it, in each language.
- [ ] It holds for one page, for several at once, with descendants, for a scheduled publish and for a workspace’s.
- [ ] The benchmark fails when a publish is refused, and holds a publish to a time of its own.
- [ ] *Cache memory* is more than nothing, and the rise in the peak is fixed or explained here.
- [ ] The large benchmark passes on SQLite and Postgres, with its numbers in `docs/performance.md`.
- [ ] No new `crombolo` command: `content publish` is quicker. Release notes say so.
