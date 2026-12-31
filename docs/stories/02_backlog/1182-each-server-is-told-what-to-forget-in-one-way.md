# 1182 — Each server is told what to forget in one way

**Epic:** M — Running at scale · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1201

## Story

As an operator, I want a server that fell behind to drop everything it keeps in memory, so that no server goes on with something old.

## Context

Item 11 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). A server that missed messages and one whose database was put back each drop a list written by hand. Faults: `1001`, `1066`.

**Read in the code 2026-12-31, nothing run. The lists do differ, and much less follows from it than this doc said.** `CacheInstructionPoller` (`packages/server/src/schema.ts`) calls `onMissed` where instructions were pruned before it read them, and both `onMissed` and `onPutBack` where the database was put back. The two are in `core.ts`. So a restore drops everything in both lists, and only a server that missed messages drops less:

| | Told by an instruction | Missed | Put back | If it isn't told |
|---|---|---|---|---|
| Pages | Yes | By its checkpoint | Yes | |
| Media | Yes | By its checkpoint | Yes | |
| Components, middleware, the site's files | Yes | Yes | Yes | |
| Extensions' settings | Yes | Yes | Yes | |
| Extensions turned on, off or installed | Yes | **Only where the settings differ** | Yes | Goes on as it was |
| The shop's products (`commerce-cache.ts`) | Yes | **No** | **No** | Old until `commerceCache.seconds` have passed |
| Search settings (`seo.ts`) | Yes | **No** | Yes | Read again after ten seconds anyway |
| Releases, the inbox, *published* | Yes | **No** | Yes | **Nothing is kept on the server.** A back office open in a browser isn't told to read again |

So the fault this doc names is not one: *old releases* are never served, and *old search settings* last ten seconds at most. What can go wrong is a product or an extension, on a server that was cut off for longer than instructions are kept.

Other things a server keeps lapse by themselves within a minute or read a revision first: e-mail settings, analytics, the forms, the definitions, the served schema.

## What it waits for

`1201`, which moves `settingsMissed` and `settle` to `live-extensions.ts`. The first two steps don't need it.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

There is nothing here for the maintainer to choose but whether it is worth building; I recommend it small.

1. **A failing test,** in `tests/database-put-back.test.ts`: two servers, one that doesn't look while a product, an extension, the search settings and a release change and the instructions are pruned. After its next look it has none of the old.
2. **One list.** `everythingAgain()` in `core.ts` does what the two do now, and drops the shop's products (`CommerceCache` gains `clear()`). The poller has one `onStartAgain` in place of `onMissed` and `onPutBack`. The packages' `settle` is called for each extension, as it is after a restore.
3. **Told and dropped in one place:** a `Record` keyed by each thing an instruction can name, holding what drops it. `onInstruction` calls one, `everythingAgain` calls them all. A new kind of instruction doesn't build without one, so nothing can be left out of the second list.

I leave out the test over the source for *a cache made outside the register*. The server has a great many maps, and what tells a cache from a list is not something a test can read. Step 3 holds what matters: whatever is told is also dropped.

**What may break.** `onMissed` is also called by mistake, where ids have a gap (Postgres). Settling every extension each time would restart none that is the same, but reads the disk: it is counted in the test.

## Acceptance criteria

- [ ] A server that missed messages, and one whose database was put back, each have nothing old after their next look: products, extensions, search settings, and a back office open on it is told to read releases and the inbox again. The test failed first.
- [ ] What an instruction names and what is dropped after a gap are one list, and leaving one out doesn't build.
- [ ] A false alarm restarts no extension.
- [ ] Tried on SQLite and Postgres, with two servers.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`. No migration.
- [ ] `docs/architecture.md` says how a new thing kept in memory joins the list. Release notes, in one line.

**Design.** None.

**Size:** S, not M.
