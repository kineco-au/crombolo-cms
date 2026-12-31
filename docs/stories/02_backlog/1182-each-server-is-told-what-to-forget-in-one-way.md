# 1182 — Each server is told what to forget in one way

**Epic:** M — Running at scale · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1201

## Story

As an operator, I want a server that fell behind to drop everything it keeps in memory, so that no server goes on with something old.

## Context

Item 11 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). A server that missed messages reloads a list written by hand, and one whose database was put back reloads another. The first leaves out releases, search settings and the inbox (checked by a second reading). Faults: `1001`, `1066`.

A fault read on the way, to be shown by a failing test first: a server that missed messages can keep old search settings and releases.

All of it was read in the 0.117.0 code and not run, so the first step is to hold what is said here with a test or a count, and to correct this doc where it is wrong.

## Plan

An outline. It is planned in full before it is built.

1. Everything a server keeps in memory that the database or files can change under it: a list here, by reading and by a test that changes each from a second server.
2. One register: whatever keeps something says how to drop it. Missing messages and a restore both drop all of it.
3. A test over the source: a cache made outside the register fails.

## Acceptance criteria

- [ ] A server that missed messages, and one whose database was put back, each have nothing old afterwards: a test changes every registered thing from a second server.
- [ ] Releases, search settings and the inbox are among them.
- [ ] A test fails where something is kept in memory outside the register.
- [ ] Tried on SQLite and Postgres, with two servers.
- [ ] The load tests are no slower than `951` would notice.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes, with what people would notice.
