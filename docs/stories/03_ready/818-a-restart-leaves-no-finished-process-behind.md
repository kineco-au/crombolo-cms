# 818 — A restart leaves no finished process behind

**Epic:** M — Running at scale · **Priority:** could · **Size:** S · **Release:** the one after 0.112.0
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

Planned and queued 2026-12-25, after reading the code:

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

- [ ] After several restarts with a workspace open, a container holds as many processes as after the first.
- [ ] A workspace process that will not end does not hold up a stop or a restart beyond its time.
- [ ] A server that is killed outright still leaves no workspace process running.
- [ ] The same where the old server stops before the new one starts (1 GB or less).
- [ ] A process that ignores being asked is killed within the limit, a workspace's or an extension's; one
      mid-build or already ending is waited for; closing twice, or with none running, is harmless.
- [ ] No command: it adds no operation.
- [ ] Tests; release notes.
