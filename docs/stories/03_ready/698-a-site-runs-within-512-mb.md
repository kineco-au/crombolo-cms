# 698 — A site runs within 512 MB, and a test holds it there

**Epic:** M — Running at scale · **Priority:** should · **Size:** M · **Release:** next after 0.107
**Depends on:** 175

## Story

As whoever runs a site on a small instance, I want a test that runs the site inside that instance's
memory and fails when it does not fit, so that a release never grows past it unnoticed.

## Context

Asked 2026-12-20. The benchmarks hold two caches to a heap budget (`175`: the published cache;
`197`: growth while serving media), measured inside the test's own process. Nothing runs a site as
a deployment does, counts the processes it starts (the server, a Deno process for each extension at
about 27 MB, a workspace's renderer), or holds the whole of it to what an instance has. The repo
states no memory an instance needs.

## Decided 2026-12-20

- **512 MB is the smallest instance** a site must run in.

Taken as the default, not asked:

- **The whole site is inside the limit:** the server, its SQLite database and every process it
  starts. With Postgres the database is elsewhere, so SQLite is the harder case and the one held.
- **The site it carries** is the large-site benchmark's `small`: 1,000 pages, one language, 200
  media, with the demo's components and one extension installed.
- **A larger size** is a row added to the same table when one is named.

## Plan

1. **Measure first,** before any budget is written: start the site in a container capped at 512 MB
   (`docker run --memory 512m --memory-swap 512m`, so nothing spills into swap) and record the peak
   for each step below. If it does not fit today, say where, fix what is cheap here, and record
   the rest in this story for the maintainer to decide.
2. **The test** (`tests/load/memory-512.load.ts`, run by `test:load`): it starts the site in the
   capped container and drives it from outside, so the limit is the kernel's and going over it
   kills the site and fails the test, naming the step it was on. Steps:
   - a first start, with every migration and the site's content written;
   - a restart;
   - pages served, 2,000 requests over every page;
   - the back office opened: the tree, a page, the media library, the Inbox;
   - a workspace opened, ten pages changed, sent, approved and merged;
   - a site import of the same content, staged and merged;
   - a rebuild of the published cache, which holds two copies at its peak;
   - one extension's screen and one workspace's rendered page.
3. **What is recorded** for each step: the container's peak memory (the cgroup's `memory.peak`), and
   the server's resident memory and heap from its status route. Each is held to a budget set from
   the first measurement with headroom, printed with the others, and kept as a table in
   `docs/testing.md` beside the large-site budgets.
4. **Where it runs:** with the load tests, in CI on a release push, and on demand through docker
   (`bun run docker:test:load`); not on every push. `--skip-load-tests` skips it with the rest.
5. **`docs/operations.md`** states the memory a site needs, from what was measured.

## Acceptance criteria

- [ ] The site of the plan starts and runs every step inside a 512 MB container with no swap; the
      test fails, naming the step, when the container is killed or a step's budget is passed.
- [ ] The peak for each step is printed and in `docs/testing.md`, with the date and where measured.
- [ ] The test runs with the load tests in CI's release run and locally through docker.
- [ ] `docs/operations.md` says what an instance needs; release notes.
- [ ] If the site did not fit when first measured: what was fixed, and what is left, in this story.
