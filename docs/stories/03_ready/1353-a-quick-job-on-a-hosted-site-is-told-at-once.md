# 1353 — A quick job on a hosted site is told at once

**Epic:** P — The command line · **Priority:** could · **Size:** S · **Release:** 0.119.0
**Depends on:** 1257

## Story

As somebody who works on a hosted site from the command line, I want a small publish or revert to end when it is done, so that I don't wait for nothing.

## Context

Found 2027-01-01 while the undo tests were mended. Since `1257` a publish and a revert on a hosted site are jobs, and the command looks at each every 2 seconds. So the smallest takes 2 seconds or more: three undos, each made and published, took over 12.

## Plan

1. The first looks come sooner and further apart after that, up to the 2 seconds there are now. Which waits is a pure function, tried with a table.
2. See whether the back office waits in the same way, and do the same there.

## Acceptance criteria

- [ ] A job that is done in a fraction of a second is told within half a second of it, for a publish and a revert, from the command line.
- [ ] A long job is asked about no more often than now once it has run for 10 seconds.
- [ ] No command and no operation is added, so nothing joins the pairs and sequences of 938.
- [ ] A release note.
