# 1254 — A test says which database it runs on, and a Postgres run is on Postgres

**Epic:** I — Hardening · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody who hosts Crombolo on Postgres, I want each behaviour the tests prove to be proven there, so that a run on Postgres that passes says something about my site.

## Context

Found 2026-12-31 by `1210`, whose tests of three routes passed on Postgres and had run on SQLite.

`tests/support/local-site.ts` makes a site folder for tests of the command line, with SQLite in a file of its own, *whatever the dialect under test*. `docs/testing.md` says that every behaviour is proven on both databases, and that a test on one alone is listed with why. `tests/dialect-skips.test.ts` holds the list to the tests, but looks only for skips. A test that brings its own SQLite is no skip, so it isn't seen: on Postgres it runs again on SQLite and passes.

**How many,** counted from the imports, 2026-12-31:

| Unit test files | |
| --- | --- |
| All | 1,194 |
| Import `local-site.ts` | 135 |
| Import it, or a helper that makes its sites with it (`workspace-ways`, `one-language-sites`, `replaced-site`) | 166 |
| Reach it through any helper; many of these only by way of `workspace-operations`, whose own sites use the run's database | 281 |
| Name SQLite in the file itself, and don't reach it | 81 |

A file may have tests of both sorts: 39 of the 135 name the run's database too. Which tests are on SQLite is known only by running them, which is the trial's first result. Many of the 81 are likely right to name it, as they are about SQLite's file.

**What it costs,** from the CI run of v0.117.1, by each test's own time, without what is done before a file's first test:

| | On the SQLite run | On the Postgres run |
| --- | --- | --- |
| All files | 169 min | 542 min |
| 130 of the 135 files | 26 min | 37 min |

The Postgres run is four jobs of two processes, each 75 to 82 minutes long. So leaving out every one of those files would take about **5 minutes** off each job, and no more. Moving them all to Postgres would add time: at the suite's own ratio, three times SQLite's, about 6 minutes to each job. So this story is for what is proven, not for the time.

## Plan

**1. A trial, which decides the rest.** It is not kept as it is.

- `localSite` takes the run's database: on Postgres a database of its own for each site, named after the run's, so that what is left is dropped with the run's (`run-databases`). Its config, the `env()` given to a command, `serveSite`, `withSiteDb` and `sessionFor` all name that one.
- `localSite` answers at once and 135 files call it so, while a Postgres database is made by asking the server. For the trial it is made in a process that is waited for. What is kept is chosen after: that, or `await localSite(…)` in each file.
- The 166 files, and those of the 81 that aren't about SQLite's own file, are run once on Postgres, through the queue. How long it took is written here.
- Each site says which database it opened, so that each test is known to have run on Postgres, or not.
- Each failure is sorted:

| Sort | What is done |
| --- | --- |
| A real fault on Postgres | A story of its own, with how to see it. Not mended here |
| The test assumes SQLite: it opens the file, copies the folder to copy the site, or reads SQLite's words | Put right where it is a line or two; listed otherwise |
| The database plays no part: words, flags, `--help`, files | Runs on SQLite alone, and is listed |

**2. What the trial says is done.** Each test either runs on the run's database, or is in *One database only* with why. Where a whole file is SQLite's, the row names the file, so 40 tests don't make 40 rows. The two rows of `media-history-moves` that say a run has one database only are looked at again: with a database for each site they may run on both.

**3. A Postgres run leaves out what is SQLite's.** A listed file isn't given to a Postgres shard, and a listed test is skipped there by name, so it is seen as skipped. The time saved in CI is measured and written here: by the table above, under 5 minutes a job.

**4. A guard that sees a helper.** `dialect-skips` refuses, unless listed:

- a file under `tests/support` that fixes a dialect (`dialect: 'sqlite'`, `CROMBOLO_DB: 'sqlite'`, `connect` with a SQLite file), and each test file that reaches it;
- a test file that does so itself.

It follows imports, as the count above did, and leaves out what is imported as a type alone. It is tried on a made-up helper and a made-up test. As a second hold, a Postgres run fails a test that opened a SQLite site and isn't listed, which catches what reading can't.

**5. `docs/testing.md`** says how a test's site gets its database, and when a test may be on one alone.

## To decide after the trial

- `await localSite(…)` in each file, or a database made while the process waits.
- If the faults found on Postgres are many: which are for 0.118.0.

## Acceptance criteria

- [ ] The trial's count is written here: how many tests ran on Postgres, how many failed, each sorted, and how long it took.
- [ ] Each real fault on Postgres has a story.
- [ ] Every test runs on the run's database, or is listed in *One database only* with why.
- [ ] A Postgres run doesn't run what is listed as SQLite's, and the time saved in CI is written here.
- [ ] A helper or a test that fixes the dialect without being listed fails the guard, tried with one of each.
- [ ] `docs/testing.md` says so.

No operation, command or setting is added. It has no release note, as nothing changes for a site.
