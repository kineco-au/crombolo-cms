# 699 — A site short of memory sheds work and says so, before it is killed

**Epic:** M — Running at scale · **Priority:** should · **Size:** M · **Release:** next after 0.107
**Depends on:** 698

## Story

As whoever runs a site on a small instance, I want the site to keep itself under the instance's
memory by giving up what can wait, and to tell administrators when it does, so that it slows down
where it would otherwise be killed in the middle of something.

## Context

Asked 2026-12-20, with story `698`. A site knows nothing of the memory it has. Its diagnostics
sample the heap and resident memory for the log (`diagnostics.ts`), and a workspace's renderer is
stopped past `CROMBOLO_WORKSPACE_PROCESS_MEMORY_MB`, but that defaults to 1,024 MB for each of up to
ten, more than a small instance has in all. Past the instance's limit the system kills the
server, whatever it was writing.

This lowers the chance of that; it cannot rule it out. The runtime has no hard cap on its heap, and
one large allocation can pass the headroom before anything is shed.

## Decided 2026-12-20

Each asked on its own:

1. **Warn at 80% of the limit, shed at 90%,** both settable. On 512 MB that is about 410 MB and
   461 MB.
2. **Past the shed threshold** published pages are always served and edits always saved. The site
   frees what it can rebuild (its caches, a collection), and gives up, until it is back under:
   - **workspace previews:** running renderers are stopped, least recently used first, and none is
     started; editing in a workspace carries on, and its preview says it is off for now;
   - **background jobs that can wait** (analytics figures, search indexing, clean-up, translation
     jobs); scheduled publishing, approvals and form handlers keep running;
   - **an extension's idle process,** started again on its next use.

   A new import, bundle install, backup or export is **not** refused.
3. **Still over, it restarts itself cleanly,** and never in a loop. After five minutes over with
   everything above given up, it stops taking requests, finishes those in hand and exits for its
   supervisor to start it again, as a deploy's restart does. It does so at most once an hour, and
   not at all when it was already over within five minutes of starting, since a restart would not
   help; then it stays up, shedding, and says the instance needs more memory. Off unless the site
   says a supervisor restarts it.
4. **Who is told:** administrators, by a banner in the back office; `crombolo status`, the
   Settings status checks and `/health`, which stays up and says degraded, so a load balancer leaves
   the site in; and a webhook when it starts shedding, when it recovers, and when it restarts
   itself or holds back from restarting.

Taken as the default, not asked:

- **The limit** is the container's (`memory.max`), else `CROMBOLO_MEMORY_LIMIT_MB`. With neither,
  as on a developer's machine, none of this runs.
- **What is counted** is everything the site runs: the container's own count where there is one,
  else the server's resident memory with that of the processes it started. Sampled every few
  seconds, with the diagnostics' sample.
- **Coming back** needs memory under the warn threshold for a minute, so it does not flap.
- **The renderers' own caps follow the limit:** where a limit is known, the default for
  `CROMBOLO_WORKSPACE_PROCESS_MEMORY_MB` and `CROMBOLO_WORKSPACE_PROCESSES` is worked out from it,
  not 1,024 MB and ten.
- **The banner** is for administrators only, in the maintenance banner's place and look. Its words,
  approved 2026-12-20:
  - close to the limit: "The site is close to its memory limit."
  - shedding: "The site is short of memory. Previews and background jobs are paused."
  - restarting did not help: "The site is short of memory. It needs a larger instance."

## Decided 2026-12-21

- **A supervisor is named by `CROMBOLO_SUPERVISED=true`,** since whether one restarts the site is a fact
  about the deployment, not the site. `crombolo status` says whether it is set.
- **Four webhook events:** `Crombolo.MemoryShort` (shedding began), `Crombolo.MemoryRecovered`,
  `Crombolo.MemoryRestart` and `Crombolo.MemoryRestartHeld`. Each carries the limit, the memory in use
  and what is paused.

## Plan

To be read from the code at the start of the build: the diagnostics sampler, the workspace
processes' pool and its memory reports (`workspace-processes.ts`), the extension processes' pool,
the jobs runner and which jobs it may hold, the caches and how each is dropped, `/health` and the
status checks, the maintenance banner, and the restart a deploy asks for (story `685`'s pending
run, so a self-restart does not lose a start-up sync).

## Acceptance criteria

- [x] In story `698`'s capped container, a site pushed past each threshold does what decisions 1
      to 3 say, in order, and comes back when memory falls. Published pages are served and an edit
      is saved throughout.
- [x] It restarts itself only as decision 3 says: once, cleanly, with nothing in hand lost; not
      twice in an hour; not when over from the start; and never where no supervisor is named.
- [ ] Administrators see the banner in each state, and nobody else does; `crombolo status`, the
      status check and `/health` say the same; the webhooks fire once for each change.
- [x] With no limit known, nothing changes.
- [x] Settings for the limit, both thresholds, the restart and its times, in
      `docs/configuration.md`; `docs/operations.md` on what a site does when short of memory;
      `docs/webhooks.md`; release notes.
- [x] Unit tests of the thresholds, the order of shedding and the restart's rules with memory
      given to them, on both databases where a job is held; the container test with `698`'s.

## Implementation

Built 2026-12-21 on `story-699`. How it behaves, for an operator, is `docs/operations.md`, "When a
site is short of memory". No migration.

- **`memory-limit.ts`** reads the container's limit and what it holds (control groups version 2 or
  1), or the resident memory of the server and the processes it started, and works out the
  workspaces' share: half of the limit, at least 192 MB each, so 1 process on 512 MB, 2 on 1 GB.
- **`memory-watch.ts`** is the thresholds, the order of what is given up, the recovery and the
  restart's rules, with the memory, the clock and every action given to it.
- **`site-memory.ts`** wires it to a node, a worker included: its caches, `workspace-processes.ts`
  (`pause`, `stopOldest`), an extension's process (`rest`), the jobs that wait (`jobs.ts`
  `waiting` and `resume`, `owner-jobs.ts` `waiting`), the outbox for the webhooks, and each
  server's standing in `key_value` (`packages/data/src/memory-standing.ts`), which the banner,
  `crombolo status` and the health check read.
- **The restart** is `serve.ts`'s: the listener stops, `pendingRequests` falls to nothing, the server
  closes as it does on SIGTERM, and it exits with 75. The supervising parent leaves with the same
  code, so nothing here ever runs two servers.

**Settled in the build:**
- *Held, not the raw count.* The container's own count includes file cache and reaches the limit on
  a site that fits (story `698`), so the thresholds are of what the kernel cannot take back.
- *The hour is the site's*, not a server's: a server's name does not outlive its restart by default.
- *Over from the start is judged each time it becomes short*, so a site that recovers and is short
  again later may restart.
- *Still short for lack of a supervisor*, it says the second sentence, not the third, and raises no
  `MemoryRestartHeld`: no restart was going to happen.
- *Analytics figures* are fetched when somebody asks for them, so the only job of theirs to hold is
  the clean-up of kept ones.
- *Every preview stops at once* when it sheds (maintainer, 2026-12-21), not one at a time as decision 2
  has it, so the banner's "Previews … are paused" is always so. One restart an hour is for the whole
  site, and the words above are approved (maintainer, the same day).
- *The published cache is kept*, since pages are served from it, and so is the shop's, which covers
  the shop being away.
- *A restart waits for a request past five seconds*, up to half an hour, then gives those in hand a
  minute.

**Tests:** `tests/memory-watch.test.ts` (rules and readings), `tests/site-memory.test.ts` (who is
told, webhooks, held jobs, the site's turn; both databases), `tests/workspace-processes.test.ts`,
`tests/extension-isolation.test.ts`, `tests/integration/restart.integration.ts` (nothing in hand
lost), `tests/load/memory-shed.load.ts` (the container).

**Not yet verified:** the banner itself, in a browser. The route that feeds it answers
administrators alone and its lines are tested, but `tests/browser/maintenance-banner.browser.ts`,
which gained a case for each state, has not been run; so the third criterion is left open.

**How often a healthy site warns:** story `698`'s steps held at most 427 MB of 512 in the run that
counted, past the 410 MB of the warning in the last step for a moment only, and it was never told:
the site looks every five seconds.
