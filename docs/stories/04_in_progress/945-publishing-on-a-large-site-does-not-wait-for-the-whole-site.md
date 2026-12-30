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

- [x] A test shows the fault first: a publish that changes no address reads nothing from the published cache.
- [x] A publish that changes a name or the address field still redirects every old address, of the page and of those below it, in each language.
- [x] It holds for one page, for several at once, with descendants, for a scheduled publish and for a workspace’s.
- [x] The benchmark fails when a publish is refused, and holds a publish to a time of its own.
- [ ] *Cache memory* is more than nothing, and the rise in the peak is fixed or explained here.
- [ ] The large benchmark passes on SQLite and Postgres, with its numbers in `docs/performance.md`.
- [x] No new `crombolo` command: `content publish` is quicker. Release notes say so.

## Implementation

- **A publish asks the database first.** `DocumentRepository.addressChanges` compares what each page's address is made of (its name, `umbracoUrlName` and the product it
  shows, in each language published) with what is live. `publishing` in `packages/content/src/operations.ts` asks it first thing in the publish's own transaction, so nothing can change
  between. Where an address could change, the publish stops before it writes, the routes are captured and it runs again. In doubt it captures.
- **Several at once** ask once, and capture once: pages chosen together, a page with those below it, and a move of several. A scheduled publish is an editor's publish, so it has it too.
- **A workspace's publish wrote no redirects at all,** by hand, at its time or in a release. It now captures the live pages it renames or moves (`workspaceAddresses`, read in slices) and redirects them.
- **There was a third wait.** A request that changes content is answered only once the site is read again (story 175). A publish that kept every address now waits for that
  2 s at most (`packages/server/src/answer-wait.ts`). Everything else waits as before.
- **The benchmark** checks every answer, holds *publish* and *publish in a burst* to budgets, and measures memory on a cache of its own from before it is built.

**The burst's budget** at Small is 1 s since 2026-12-31. In CI on Postgres its p95 was 995, 896 and 1,275 ms in three runs of the same code, against 500 ms failing past 1,000: seventeen publishes wait for each other, and one alone takes 95 to 165 ms there.

**Measured at Small.** On SQLite a publish while pages are read went from 90 ms to between 31 and 36 ms; on Postgres it takes 79 ms, with no run from before. Bursts of 17 at once
vary with what else the machine does: 190 to 215 ms in three runs before on SQLite, 133 to 762 ms in four after, and 517 ms in the one on Postgres, against a budget of 500 ms that fails
past 1,000. The question itself takes 0.5 ms; what varies is the wait for the site to be read again, beside the publishes still running. Medium and Large have not been run.

**The rise in peak memory** is not explained. What was ruled out:

- *The rebuild at Medium.* Four rebuilds each on SQLite took 155 to 201 MB above the snapshot kept at `32b4b68b3`, and 121 to 200 MB on this branch. A snapshot was 150 MB on both.
- *Bun:* 1.4.4 in both weekly runs. *The code that reads the pages* (`loadPublished`, the value history) and the benchmark are the same in both.
- *Chance* is unlikely: the three weekly runs up to 2026-12-13 gave 519 to 557 MB on both databases, the two since 721 to 854 MB.

Not ruled out: `rowsAsTypesAre` (story 599), run for each page since, which leaves more for the collector at Large than Medium shows; and the cache being built at start since story 570.
The peak counts memory not collected yet, so it moves with when that happens. The old figures also left out the snapshot already held, so the new ones are higher, by about one snapshot.

Tests: `tests/publish-reads-no-addresses.test.ts`, and one each in `tests/commerce-catalogue.test.ts` and `tests/file-items.test.ts`. `tests/redirects.test.ts` is unchanged.

**What is left, 2026-12-30.** The rise in the peak has no explanation yet, so that criterion is open, though *cache memory* now measures something. Medium and Large have not been run since the change: at Large SQLite takes about 160 minutes and Postgres 70 in the weekly workflow (`bench-large.yml`), which measures it on the first
Sunday after `main` is pushed, or when started by hand. Its figures then go in `docs/performance.md`.
