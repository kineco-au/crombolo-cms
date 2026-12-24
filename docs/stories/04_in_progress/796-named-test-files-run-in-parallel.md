# 796 — Named test files run in parallel

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** to be decided
**Depends on:** —

## Story

As someone building a story, I want the test files I name to share this machine's processors, so that a
story's own tests take a quarter of the time and the next run waits less for its turn.

## Context

Asked for by the maintainer 2026-12-24, after measuring where build time goes. Of 156 hours of build
agents' time, 59% was waiting for tests, queueing for a turn included, and 7% was reading code.

`bun run test` splits the whole suite over up to six processes by `tests/shard-weights.json`. Naming a file
or a filter runs one `bun test` instead (`scripts/test-parallel.ts`), so a story's twenty or thirty files
run one after another on one processor.

Tried 2026-12-24 in `cms-test-sqlite`, on 28 files: 287 seconds in one process, 76 over six, all passing
both times. The slowest single file was 35 of them, so more processes would gain little more.

## Decisions

Taken as defaults, the maintainer's to change:

1. **Two or more named files are split** as the suite is, over as many processes as it uses, never more
   than there are files. One file, a name filter (`-t`), `--rerun-each` or a snapshot update stays one process.
2. **`CROMBOLO_TEST_SHARDS=1` still means one process,** for a failure that depends on order.
3. **A part of a file's name works as it does now,** taking each file it matches.
4. **Postgres keeps its own lower number,** as in the suite.

## Acceptance criteria

- [x] `bun run test <files>` with two or more runs them in parallel, by their times in `shard-weights.json`,
      and ends with one total, naming each failing test and its file.
- [x] It exits 1 if any process fails, one that stops without printing totals included.
- [x] Each named file is run once. A name that matches none is an error, not a pass.
- [x] One file, `-t`, `--rerun-each` and `--update-snapshots` run as before, output as it comes.
- [ ] `docker compose run --rm cms-test-sqlite bun run test <files>` and the Postgres service do the same.
- [ ] CI's `--shard` jobs and the whole suite run as before.
- [x] The 28 files of the trial are timed again and the figure is written here.
- [x] Tests of the split in `tests/test-parallel.test.ts`; `docs/testing.md`.

## Implementation

`scripts/test-parallel.ts`: `namedFiles` turns names into files, `splittable` says whether the flags allow a
split, and the files go through the suite's own `shards()`.

The trial's 28 files, 2026-12-24 in `cms-test-sqlite`, 427 passed and 5 skipped both times:

| | Seconds |
| --- | --- |
| One process (`CROMBOLO_TEST_SHARDS=1`) | 328 |
| As built, six processes | 74 |

`change-transfer`, alone in the slowest process, sets the floor.

- Any flag but `--timeout` keeps one process, not only the three named above: `--bail`, `--coverage` and a
  reporter's file each mean something else once split.
- Names are checked before anything runs, one process included. `bun test` passes over a name that matches
  nothing when another matches, and drops a part of a name given beside a `./` path.
- A part of a name is looked for in `tests/` only. `bun test` also took the vendored client's own tests.
- A process that ends without its totals fails the run even if it exited 0, in the whole suite and CI's jobs
  too; the end of the run names the file it stopped in and the files it never reached.
- One plain `bun test` is not watched like that: a single file calling `process.exit(0)` still ends in 0.

Still to be shown: a run on the Postgres service (its limit of four processes was seen without a server), and
the whole suite, tried here on eight stand-in files and on one real `--shard 40/60` job (126 passed).

## Notes

- `namesTests` decides today. `shards()` in `scripts/test-shard.ts` takes any list.
- Each process migrates one database and copies it, so a very small file gains nothing from a process of
  its own.
