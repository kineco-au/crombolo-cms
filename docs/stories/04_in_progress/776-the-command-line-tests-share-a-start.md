# 776 — The command line's tests share a start

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.110.0
**Depends on:** —

## Story

As a maintainer, I want the command line's tests to run many commands for the cost of starting once,
so that the full suite takes noticeably less time and proves as much.

## Context

Asked for by the maintainer 2026-12-23, after a scan of the suite. In that day's full SQLite run, 80 of
the 712 unit test files start `packages/cli/bin/crombolo.ts`. They hold 831 of 8,696 tests, a tenth, and take
1,512 of 3,671 seconds of the time spent in tests, two fifths.

Most of it is not the command. Each one starts a process that loads oclif, the CLI and the server before
it does anything. Three starts that only printed a command's help took 3 seconds each, on a machine
busy with a test run: to be measured again on an idle one. A test often runs five to twenty.

The tests are worth having: they hold each command to its output, its refusals and its exit code, here
and over `--profile`. What costs is how they start one.

What a command touches of its process, read 2026-12-23: `process.exit` in `main.ts`, `process.env` in some
twenty files, the working directory, and what it writes to standard output and error. Nothing changes
directory itself. Each test file has a helper of its own that starts one.

## Decisions

Proposed; the suggestion of each was taken as a default on 2026-12-24, and is the maintainer's to confirm:

1. **How commands share a start:**
   - **A process kept warm beside the tests** (the suggestion): one child for a test file, with the CLI
     loaded, handed each command with its arguments, folder and environment, and answering its output
     and exit code. Still a process apart from the test's own server, as a person's is.
   - **Inside the test's own process,** by calling `main`. Fastest, but the command then shares its
     environment, folder and open databases with the server the test runs, so a fault between two
     processes would not be found.
2. **What still starts the real one:** a command of each kind, at least one with `--profile`; every test of
   start-up, hand-off, signals, input, colour and output cut off at exit; and the integration suite,
   as today.
3. **One helper** in `tests/support/`, in place of each file's own.

## Acceptance criteria

- [ ] Measured first, on an idle machine and in docker, and written in the Implementation: what one
      start costs, what a command costs without it, and how long the 80 files take. If sharing a
      start saves less than a quarter of their time, the story stops there and says so.
- [x] One helper runs a command and answers its output, its errors and its exit code. Every file that
      only wants those uses it, and none has a helper of its own.
- [x] No test is removed, and none checks less: each file has the same tests and expectations.
- [x] A command leaves nothing for the next: its environment, folder, exit code, open databases and
      anything it keeps in a module. A test runs two that would show it, in either order.
- [x] A command that never ends, or ends its process, fails its own test by name and not the next one's.
- [x] The tests of decision 2 start the real one, and `docs/testing.md` lists which those are and says when
      a new test should.
- [x] The full SQLite and Postgres suites pass. The time of the 80 files, and of the whole suite,
      is in the Implementation before and after, and `tests/shard-weights.json` is made again from CI.
- [x] No operation is added, so there is no command.

The first is unticked because the machine was not idle. The measurement itself is below, and is well past a quarter.
The full suites passed on both databases in CI (run 51523930422).

## Implementation

**Measured, 2026-12-24,** in the SQLite test container on a 14-core Mac with two other builds running beside it, so not idle.
Old and new ran in turn (A, B, A, B) on the converted tree, the old way by `CROMBOLO_TEST_OWN_START=1`, which starts every
command alone. Load is the host's one-minute average.

| | Starting each | Sharing | Saved |
| --- | --- | --- | --- |
| One command, median of 8, seven commands (load 3 to 6) | 500 to 595 ms | 130 to 207 ms | some 70% |
| The 80 files, seconds in tests, median of 3 (load 4 to 13) | 2,184 (2,141 to 2,283) | 1,094 (1,070 to 1,103) | 50% |
| The 80 files, wall clock on six processes | 393 s | 200 s | 49% |
| 58 more that use `local-site.ts`, seconds in tests, 2 runs (load 6 to 9) | 958 and 987 | 576 and 569 | 41% |

- The tree before the change took 2,273 s for the 80 files (one run, load 2 to 12) and made 2,191 starts; now 70 are left.
  The 58 made 960; now none. The shared processes are not in those counts: mostly one for a file that runs a command.
- A start costs about 540 ms and 1 s of processor time. With everything kept loaded a command takes 11 to 30 ms. Loading
  all of crombolo again for each took 210 to 290 ms, so only the CLI, oclif and the site's files are loaded again.
- The same tests ran and passed each time: 809 in the 80 files; 657, and 4 skipped, in the 58.
- The whole suite on SQLite, six processes, with no other build running (load 3 to 6): 844 s starting each, 606 s sharing, so
  28% less. The same 8,963 tests passed each way, and 29 were skipped. One run of each.

**Built.** `tests/support/command.ts` (`command`, `commandBeside`), `command-child.ts` (the process) and `command-state.ts` (what
the packages under the CLI keep in a module). `docs/testing.md`, "The command line, by name", says how it works, which tests start
the real one and when a new one should. `tests/command.test.ts` holds the shared process to a real start's answers, runs commands
that leave everything they can and others that look, in both orders, and has one that never ends, one killed and one that exits early.

**Defaults taken**
- The three suggestions above.
- A package's module that keeps something is found by its source: a `let`, or a collection the file changes, at the top level. State
  held another way, in a closure or a class's static field, is not found. The scan sees no static field that changes now.
- A command given standard input, or run where there is a `.env`, starts its own process, as Bun reads those as it starts.
- A file's own small function that names its folder and environment stays, and calls the helper.

**The shard weights, 2026-12-24,** are from that run. `bun run ci:weights` first gave 73 seconds for all 734 files: on GitHub
`bun test`'s output now comes all at the end, and a file was timed by when its lines came. It adds up the time each test took
instead, from the jobs' logs, which comes to 97% of what the jobs' processes ran. The timings the jobs uploaded are gone.

**What is left, 2026-12-30.** The first criterion alone: the same measurement on a machine with nothing else running, of one start, one command without it, and the 80 files, with `CROMBOLO_TEST_OWN_START=1` for the old way. Everything else is done and has been in the suite since. If the figures above are enough, the maintainer
can say so and it closes.
