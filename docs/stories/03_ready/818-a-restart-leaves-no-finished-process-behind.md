# 818 — A restart leaves no finished process behind

**Epic:** M — Running at scale · **Priority:** could · **Size:** S · **Release:** 0.112.0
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

1. `close()` in `packages/server/src/workspace-processes.ts` answers once each process has ended, within the time a stop is
   given, and the server waits for it.
2. The same is checked for the processes extensions run in.

## Acceptance criteria

- [ ] After several restarts with a workspace open, a container holds as many processes as after the first.
- [ ] A workspace process that will not end does not hold up a stop or a restart beyond its time.
- [ ] A server that is killed outright still leaves no workspace process running.
- [ ] No command: it adds no operation.
- [ ] Tests; release notes.
