# 818 — A restart leaves no finished process behind

**Epic:** M — Running at scale · **Priority:** could · **Size:** S · **Release:** 0.113.0
**Depends on:** 814

## Story

As whoever runs a site in a container for months, I want each restart to leave nothing behind, so that the
container never runs out of processes.

## Context

Found testing story `814`, 2026-12-25: ten restarts in a row in one container, each with a workspace open. Memory ended
where it began, but the list of processes grew by one each time. Each is the old server's workspace process,
finished and never cleared away (state `Z`), and holds no memory.

The server's `close()` stops its workspaces' processes and exits without waiting for them to end. They pass to
the container's first process, `crombolo start`, which clears away only the ones it started itself. Run with
`docker run --init` there should be none, as something else is first; that was not tried.

## Plan

Planned and queued for 0.113.0 2026-12-25, after reading the code:

1. **Reproduced first:** an integration test restarts a site several times with a workspace open and
   counts the finished processes left. It fails before the fix.
2. **`close()` in `packages/server/src/workspace-processes.ts`** asks every process to end, waits up to 2
   seconds (as `pause()` does), then kills any left and waits for those. That includes a build of a
   workspace's islands, and a process told to end just before. The server's own `close()` waits for it.
3. **Extensions' processes** are waited for already (`stopJobs` in `core.ts`), but with no limit: they
   take the same one, through one shared helper.
4. **Docs:** `docs/operations.md`, "Restarting", says what a stop waits for, and that a server killed
   outright, or stopped by its 10-second limit, can still leave one, which `docker run --init` clears.

The official image gets no init program of its own: that would help that image alone.

## Acceptance criteria

- [x] After several restarts with a workspace open, a container holds as many processes as after the first.
- [x] A workspace process that will not end does not hold up a stop or a restart beyond its time.
- [x] A server that is killed outright still leaves no workspace process running.
- [x] The same where the old server stops before the new one starts (1 GB or less).
- [x] A process that ignores being asked is killed within the limit, a workspace's or an extension's; one
      mid-build or already ending is waited for; closing twice, or with none running, is harmless.
- [x] No command: it adds no operation.
- [x] Tests; release notes.

## Implementation

- **One helper**, `processEndings` in `packages/server/src/process-endings.ts`: `end` asks a process to
  end and kills it after two seconds, `gone` waits for all it was given, together. Each extension and the
  workspaces' processes have one, so a process asked to end just before is still waited for.
- **Every stop goes through it**, not the last one alone: a process stopped as idle, over its memory or for its
  place is killed too if it ignores being asked, and `pause()`, which stopped waiting at two seconds, now kills.
- **A build of a workspace's islands** is killed at once with its workspace's process, as before, and is now
  waited for.
- **Once closing, none is started:** a workspace's page asked for then answers as while previews are off, and an
  extension stopped while it is being built does not start its process afterwards.
- **Order:** extensions' processes are waited for with the jobs, workspaces' after them, as what a request left
  until after its answer may still run there. So the two can take two seconds each, within the server's ten.
- **Tests:** `tests/integration/restart-processes.integration.ts` takes in what a server leaves, as a container's
  first process does, so it fails without the fix wherever it runs on Linux. `tests/process-endings.test.ts`,
  and cases in the workspaces', islands' and extensions' tests.
- **`docker run --init`** was tried with a small program that leaves a finished process: one left without it, none with it.
- **Gap:** a workspace's process busy in an endless loop when its server is killed outright was not tried.
