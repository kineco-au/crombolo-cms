# 763 — A workspace command's JSON is only JSON

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.109.0
**Depends on:** none

## Story

As someone scripting Crombolo, I want `crombolo workspace … -o json` to print its answer and nothing
else, so that what reads it can parse it.

## Context

Met following story `736`'s walkthroughs on a site made with 0.108.0, 2026-12-23, beside the running
site. `crombolo workspace list -o json` starts with the server's own log line, `INF crombolo·server
Crombolo 0.108.0 started on node …`, on standard output. `members`, `audit` and `workflows list` do
not. The tests miss it as they set `CROMBOLO_LOG_TO_CONSOLE=false`. Not yet tried with the site stopped.

The same commands sometimes warn "Background work is waiting: … none has been seen for five minutes"
while a node that does it is running beside them. Why is not known.

## Acceptance criteria

- [x] Every `crombolo workspace` command prints only its answer on standard output, as text and with
      `-o json`, with the site running and stopped; a test that leaves the console log on.
- [x] The same holds for every command that opens the site's database, so that another cannot do it: a
      test refuses one that makes a server without `besideSite`, which is what keeps the log apart. Four
      are run as a person runs them.
- [x] No warning about background work while a node that runs it is up; a test.
- [x] The release notes.

## Implementation

Built 2026-12-23.

- **The log.** A command that works through the site makes a server of its own in the process
  (`besideSite`, `server.ts`), and that server set up the console log on standard output. It is on
  standard error for such a server now, as text and as JSON (`consoleOnStderr`, `logging.ts`).
  `crombolo start` logs as before. `members`, `audit` and `workflows list` read the database without a
  server, which is why they were clean.
- **The warning.** Such a server is a `web` node, and a `web` node runs no jobs, so the watch took it for
  one that leaves its jobs to a worker and found none. Only an `all` or `api` node with
  `CROMBOLO_JOBS=off` does that (`leavesJobs`, `job-wake.ts`), so only those say it. A `web` node beside
  an `api` node that ran the jobs said it too, for as long as it was up.
- **Tests:** `tests/cli-output.test.ts`, and one in `tests/worker.test.ts`. On the old code all but the
  test of the source fail. Every command but `start`, `init`, `install`, `login`, `mcp` and `restart`
  was run once by hand with `-o json` and the log on: 374, none printing anything but JSON or nothing. Eight
  of them were cut off at 30 seconds on a busy machine; one, `workspace list`, takes a second alone.
