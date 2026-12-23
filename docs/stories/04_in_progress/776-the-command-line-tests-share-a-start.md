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

Proposed, to settle when it is planned, once both are measured:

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
- [ ] One helper runs a command and answers its output, its errors and its exit code. Every file that
      only wants those uses it, and none has a helper of its own.
- [ ] No test is removed, and none checks less: each file has the same tests and expectations.
- [ ] A command leaves nothing for the next: its environment, folder, exit code, open databases and
      anything it keeps in a module. A test runs two that would show it, in either order.
- [ ] A command that never ends, or ends its process, fails its own test by name and not the next one's.
- [ ] The tests of decision 2 start the real one, and `docs/testing.md` lists which those are and says when
      a new test should.
- [ ] The full SQLite and Postgres suites pass. The time of the 80 files, and of the whole suite,
      is in the Implementation before and after, and `tests/shard-weights.json` is made again from CI.
- [ ] No operation is added, so there is no command.
