# 814 — `crombolo restart` does not run out of memory with a workspace open

**Epic:** M — Running at scale · **Priority:** must · **Size:** S · **Release:** 0.111.1
**Depends on:** 718

## Story

As whoever runs a site on 512 MB, I want `crombolo restart` to restart it while an editor has a
workspace open, so that installing code or an extension never takes the site down.

## Context

Found cutting 0.111.0, 2026-12-25: of the restarts in the 512 MB load test, about half were killed for
memory. 0.110.0 does the same. Nothing is killed with no workspace open.

**The cause** is the command, not the restart. `crombolo restart` only signals the running
`crombolo start` and waits, but it imported `support/site.ts` for the current directory, and that file
imported the whole of `@crombolo/server`. So a second copy of the server's code was loaded beside the
one still serving. Sampled every 60 ms in a 512 MB container:

| Process, as the restart began | MB |
| --- | --- |
| the server | 217 |
| the workspace's process | 94 |
| `crombolo restart`, growing in a fifth of a second | 8, then 160 to 172 |

The kernel's log names the same two each time: the server, then the command. The same restart asked for
by signal alone peaked at 372 to 411 MB and was never killed, in six runs.

## Decision

The command stops loading the server. Closing workspaces' processes before the old server drains was
looked at and is not needed.

## Acceptance criteria

- [x] `crombolo restart` never loads the server's code, held by a test.
- [x] The 512 MB load test restarts a used site with a workspace open six times running, none killed.
- [x] What the command says, its flags and `--profile` are as they were. It adds no operation, so no command.
- [x] Release notes.

## Implementation

`siteConfigAt` in `packages/cli/src/support/site.ts` imports the server when it is asked for a config,
not when the file is loaded, so every command that only wants the directory is lighter too.
`tests/supervise.test.ts` reads what the command loads.

Six runs of the 512 MB load test after it, 2026-12-25: peaks of 380, 401, 424, 424, 431 and 447 MB, none killed.
The command holds about 45 MB.

**The test's heap budget for its first, plain restart is 220 MB, not 175.** The sixth run missed it by 2 MB. Of 43
runs, before and after this change, 36 read 85 to 96 MB and 7 read 173 to 177, as the sample falls after or before a
collection. 220 is the most measured with 25% over, the file's own rule.

**Released in 0.111.1,** 2026-12-25: the browser suite passed in CI on its commit, 265 tests.
