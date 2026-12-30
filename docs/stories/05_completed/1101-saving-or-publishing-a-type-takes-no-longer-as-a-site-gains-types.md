# 1101 — Saving or publishing a type takes no longer as a site gains types

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As a developer on a site with many types, I want saving or publishing a type to take about as long as it did when the site was new, so that the work doesn't slow down as the site grows.

## Context

Reported by people who host Crombolo, 2026-12-30, from 0.116.0 on Postgres: two installations of one site, one where people work and one that receives its changes. Four people at once made random edits for two days, which together made about 39 page types, 10 item types, 37 data types, 80 pages, 41 Library items and 35 pictures. Seconds, as median / slowest, in the first and the last quarter of each day:

| Where | Request | Day 1, first | Day 1, last | Day 2, first | Day 2, last |
|---|---|---|---|---|---|
| Where people work | `POST document-type` | 3.0 / 3.7 | 9.6 / 13.1 | 6.6 / 7.3 | 2.5 / 10.7 |
| | `PUT document-type/{id}` | 1.1 / 1.2 | 12.4 / 15.2 | 1.6 / 1.7 | 12.0 / 12.6 |
| | `POST workspaces/{key}/publish` | 0.4 / 1.9 | 6.5 / 24.7 | 1.0 / 6.8 | 9.9 / 22.4 |
| Where changes are received | `PUT changes?stage=true` | 0.3 / 1.3 | 7.2 / 9.0 | 0.5 / 8.9 | 14.2 / 16.5 |
| | `POST workspaces/{key}/publish` | 0.6 / 1.7 | 2.0 / 9.4 | 1.0 / 9.4 | 14.0 / 16.6 |

`POST document-type/import` took 2.5 for the first and 10 to 15 for later ones, and `PUT document-type/{id}/import` up to 21.6.

**What is known.** The publishes that carry types are the slow ones; those with only content or files are much quicker. For one change, staging took 15.1 s and publishing 15.8 s, with nothing logged between but “Views changed”. Processor use averaged 15 to 35% of what each server has, and memory stayed well under its limit.

**What is not.** The cause: it was not profiled, nor made to happen on a developer's machine. The low processor use may mean many small queries waited for, which is a guess. The kinds of work differ between the quarters and other requests ran at the same time, so the figures are a trend and not a curve. None of it is measured on 0.117.0, which changed how types are saved (`1005`, `1008`, `1066`, `1069`).

`945` is about publishing pages and their addresses, not types.

## Acceptance criteria

- [x] A benchmark saves, stages and publishes one type on sites of 10, 50 and 200 types, on SQLite and Postgres, in Main and in a workspace, and on the site that receives the change. It is run first on the code as it is, and the figures are in `docs/performance.md`. `tests/load/type-saves.bench.ts`; the tables have both.
- [x] What grows with the number of types is found and written down there: the statements sent, up to 32,588 for one save at 200 types and 433 now.
- [x] Saving, staging or publishing one type repeats no work for every other type, but where it must, which is said. What is left is in “What is still done for every type”: reading and checking the whole set, a workspace's copies, and the check of the components.
- [x] Each of the three holds to a budget at 200 types that the benchmark fails on, and is there for `951`, in 0.118.0, to watch. The code before fails it at every size on both databases. `tests/type-statements.test.ts` holds the statements in the default suite.
- [x] The tests of types, of their files and of the pairs and sequences of `938` pass unchanged on SQLite and Postgres. Run again after the review's fixes with `main` merged in, 2026-12-30: 184 files on
      each, all passing but the version check that waits for the release, and `keys-per-workspace`, whose two new queries were then read, listed and tried on both.
- [x] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it makes what is there quicker.
- [x] Release notes, under what changed for people who host.
