# 623 — A second `api` node is noticed

**Epic:** M — Running at scale · **Priority:** should · **Size:** S · **Release:** 1.0
**Depends on:** —

## Story

As someone running a site on several nodes, I want to be told when two nodes serve the back office at
once, so that I do not rely on a set-up nobody has tested.

## Context

One node in the `api` or `all` role, with any number of `web` nodes, is what is tested. Nothing stops
a second, and story `185` lists what goes wrong: a type changed on one makes the other refuse writes
until it restarts, and live updates and some progress are seen only on the node they began on.
`185` is for a release after 1.0, as it can be added without breaking a site.

**A flat refusal would do harm.** A host replacing a node usually starts the new one before stopping
the old, so two are running for a while on every deploy. Each node already records itself in
`server` (`liveNodes`, `packages/data/src/cluster.ts`).

## Decisions

Taken 2026-12-18.

1. **Warn, never refuse:** once two `api` or `all` nodes have been live together longer than ten
   minutes, longer than a deploy takes. A deploy that starts the new node before stopping the old warns
   nobody, and `/health` stays 200.
2. **The words,** approved 2026-12-18, with the nodes and how long named:
   - the Settings health check, Servers, and `crombolo status`: "Multiple API servers are running:
     api-1 and api-2, for 25 minutes. Running multiple API servers at once is not supported. Stop all
     but one."
   - the log, once: "Multiple API servers are running: api-1 and api-2. Running multiple API servers
     at once is not supported (docs/operations.md)."
   - `crombolo status --json`: a `backOffice` entry naming the nodes and since when.

No design board: the warning is a line in the existing Servers check.

## Acceptance criteria

- [x] Two `api` or `all` nodes live together past the limit are named in a warning: once in the log,
      in the Settings health check, and in `crombolo status` and its JSON.
- [x] A node replaced by another within the limit warns nobody.
- [x] A node that crashed, and is still listed until it ages out, does not count as live.
- [x] `/health` stays 200: a warning must not make a load balancer drop both.
- [x] `web` and `worker` nodes do not count.
- [x] `docs/operations.md` says one `api` node is supported, what happens with two, and what to expect
      while that one is down: the public site answers from `web` nodes, and nobody can edit.
- [x] Unit tests on Postgres. On SQLite roles cannot be split, so `docs/testing.md` says why it is
      not tested there.

## Where it is

Built 2026-12-18.

- `packages/server/src/back-office-nodes.ts`: each `api` or `all` node on Postgres checks every
  minute (`createBackOfficeWatch`, started with the node's jobs in `core.ts`) and notes in
  `key_value` (`Crombolo.Cluster.BackOffice`) when it first saw each other back-office node live
  beside it. Two together past ten minutes, counted from when the second was first seen, are said
  once in the log for each time they overlap. A node not seen for a minute is not live; `web`,
  `worker` and rows with no role are not counted, and with one or none left the note is dropped.
- The Servers health check (`adapters/health.ts`) and `siteStatus` (`status.ts`) read the note
  against the nodes live now, so neither writes. `crombolo status` prints the warning and its JSON
  carries `backOffice: { nodes, since, warning }`, null otherwise. It is not one of `problems`, so the
  command's exit is unchanged; `/health` does not read it.
- `tests/back-office-nodes.test.ts`: the counting and the words on both databases, without one; the
  log, the health check, a replaced node, a crashed one, `crombolo status` and `/health` on Postgres,
  listed in `docs/testing.md`, "One database only".
- `docs/operations.md`, "One `api` node".
