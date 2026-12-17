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

## Decision to make before starting

- **Warn or refuse.** Recommended: warn, once two have been live together longer than a deploy takes,
  ten minutes to begin with. Refusing at start would stop deploys that replace a node.

## Acceptance criteria

- [ ] Two `api` or `all` nodes live together past the limit are named in a warning: once in the log,
      in the Settings health check, and in `crombolo status` and its JSON.
- [ ] A node replaced by another within the limit warns nobody.
- [ ] A node that crashed, and is still listed until it ages out, does not count as live.
- [ ] `/health` stays 200: a warning must not make a load balancer drop both.
- [ ] `web` and `worker` nodes do not count.
- [ ] `docs/operations.md` says one `api` node is supported, what happens with two, and what to expect
      while that one is down: the public site answers from `web` nodes, and nobody can edit.
- [ ] Unit tests on Postgres. On SQLite roles cannot be split, so `docs/testing.md` says why it is
      not tested there.
