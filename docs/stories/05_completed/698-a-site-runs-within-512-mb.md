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

- [x] The site of the plan starts and runs every step inside a 512 MB container with no swap; the
      test fails, naming the step, when the container is killed or a step's budget is passed.
- [x] The peak for each step is printed and in `docs/testing.md`, with the date and where measured.
- [x] The test runs with the load tests in CI's release run and locally through docker. (CI's first run
      was 0.108.0's, 2026-12-23, on x64: see `docs/testing.md` for what it measured.)
- [x] `docs/operations.md` says what an instance needs; release notes.
- [x] If the site did not fit when first measured: what was fixed, and what is left, in this story.

## Built (2026-12-21)

- **The test** (`tests/load/memory-512.load.ts`): one test running the plan's steps in order, each
  measured and held to its budget; how it runs, what each figure is, the budgets and the
  measurements are in [`testing.md`](../../testing.md), "A site within 512 MB". The driver,
  `CappedSite` (`tests/load/support/capped-site.ts`), takes any image, limit and environment, and
  `step(name, work)`; the site is `tests/load/support/memory-site.ts`. Story `699` runs in them.
- **How the container is started:** the test runs where docker is, on the machine or a GitHub
  runner, and starts the container itself. The other way, a test container given the docker socket,
  needs docker's command line in the image, the socket mounted and every path translated, for the
  same container. So `docker:test:load` runs it from the host after the two it runs in containers,
  and CI's `load (sqlite)` job runs it in `test:load`.
- **The image is the one a release publishes,** built from the checkout, not the source mounted in
  the test image: an extension linked from the repository is refused in production, and what is
  measured is what an operator runs. It takes some 40 s to build.
- **The site is Harbourstone,** the demo with an extension, in one language.
- **The figures of the server** come from its own report in the log
  (`CROMBOLO_HEAP_INTERVAL_SECONDS`), as no status route answers them.
- **The budget is on what the container held,** not `memory.peak`: the peak counts file cache, which
  the kernel gives back, and reaches 512 MB on a site that fits. The peak is printed and in the
  table.

### It did not fit at first

| Step, MB held (one run before, the most of nine after) | Before | After |
| --- | --- | --- |
| first start | 490 | 405 |
| restart | 417 | 316 |
| 2,000 page requests | 314 | 235 |
| back office | 469 | 385 |
| workspace of ten pages | 404 | 249 |
| site import | 459 | 392 |
| published cache rebuild | 436 | 273 |
| an extension's screen and a workspace's page | killed | 433 |

**Fixed here:**

- **The supervisor held 100 MB** for as long as the site ran, since `crombolo start` loaded every
  command, and the server with them, before supervising. `bin/crombolo.ts` now supervises before
  loading any (`supervisesAlone`): about 20 MB. `start --from`, which makes the site first, is as it
  was. What is wrong with the flags the server child says, and its last words are passed on before
  the supervisor leaves.
- **The server's heap was sized for the machine,** not the container. On an instance of 1 GB or less
  `heapSizing` (`supervise.ts`) gives the runtime half of the instance's memory: about 100 MB less
  held in the rebuild after an import, and 40 in the last step. The whole of the instance's memory in place of
  half made no difference.

**Left, for the maintainer to decide:**

- **`crombolo restart` does not fit once the site has been used.** It runs the new server beside the
  old. Just after a start that held 449 to 459 MB; after the import and the rebuild, with 272 MB held
  already, the kernel killed it. The test's restart is therefore a stop and a start, and
  `operations.md` says to do the same on 512 MB. It could stop the old server first where the
  instance is small, an outage of some two seconds; or refuse, saying why.
- **A workspace's process** (118 MB) fits once. The default of ten at up to 1,024 MB each does not;
  story `699` works both out from the limit.
- **Starting the server** briefly takes about 100 MB more than it keeps, as the runtime reads the
  packages' TypeScript. Publishing them built would lower it; not tried.

**Found on the way, not part of this:** a workspace with a changed template cannot show a page whose
templates call `site()`: its process is given no site services ("site() has no site services in this
render."). Every page of Harbourstone does, for its cart link, so the test's workspace changes that
component to a plain link. Fixed in story `717`, and the test's workspace now changes the footer
instead.

**Not run:** the test on a GitHub runner (x64), so the third criterion is open: it is wired into
CI's release run and works locally, and first runs there with the next `--release` push; its figures
here are from arm64.
