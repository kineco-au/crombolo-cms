# 939 — Operations are tried on sites set up as real ones are

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 938, 1124

## Story

As someone whose site has its own settings, I want what Crombolo does tried with those settings on, so that a fault doesn't wait for my site to find it.

## Context

Asked for by the maintainer, 2026-12-27, for the stability release. Of 0.116.0's faults, 15 were reported by people who host Crombolo, and five of
those stories (`906`, `909`, `912`, `913` and `914`) name a site with `mainWorkspaceOnly: true`. On 2026-12-27, 18 of the 945 test files in `tests/` turned
it on. `892` and `938` try their operations on a site with the settings it starts with.

**The set-ups:**

| Set-up | What it changes |
|---|---|
| Main takes changes only from a workspace | what is refused in Main, and what a workspace has to offer instead |
| A workflow covers the pages and types | what waits for approval, and what is decided by it |
| Three languages, one of them mandatory | what is live in which language |
| Someone held to a folder and to one language | what they see, and what they may change |
| Schema files, against types made in the back office | where a type's definition comes from |
| All of these at once | what only their combination does |

**Decided** (2026-12-28): each operation alone runs on every set-up on every push, and the pairs on the two set-ups on release builds only. Those pairs are about
5,200 more tests, about 45 minutes of work on SQLite and over 3 hours on Postgres before they are split across jobs.

## Plan

1. **One list of set-ups,** each saying how a site is given it and what it refuses, with why. `938`'s tests read it; a test holds the settings of
   `crombolo.config.ts` against it.
2. **Each operation alone on every set-up,** committed failing, then what fails is grouped by cause and fixed.
3. **The pairs on the two set-ups,** and the random sequences given a set-up by their seed.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Built after `1124`, so that it is written once, for a site whose Main is read only.

## Acceptance criteria

- [ ] `938`'s operations, pairs and rules run on each set-up. What a set-up refuses is on a list with the reason a person is given, and a refusal not on
      the list fails.
- [ ] Every operation is tried alone on every set-up, and the pairs on *Main takes changes only from a workspace* and on *all at once*. The random
      sequences pick a set-up from their seed.
- [ ] A setting added to `crombolo.config.ts` that changes what may be done has a set-up, or is on a list with why not. A test fails otherwise.
- [ ] The tests are committed failing before any fix. Every fault found is fixed in 0.117.0, here or in a story of its own.
- [ ] Each operation alone runs on SQLite on every push. The pairs, and all of it on Postgres, run on release builds only, with the time they add measured and written here.
- [ ] No new `crombolo` command: nothing a site does changes. `docs/testing.md` says how a set-up is added.
