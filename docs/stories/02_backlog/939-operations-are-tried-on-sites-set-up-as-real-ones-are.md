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
| A workflow covers the pages and types | what waits for approval, and what is decided by it |
| Three languages, one of them mandatory | what is live in which language |
| Someone held to a folder and to one language | what they see, and what they may change |
| Schema files, against types made in the back office | where a type's definition comes from |
| All of these at once | what only their combination does |

Main taking changes only from a workspace was a set-up too. Since `1119` every site is so, and `1124`’s pairs try it.

**Decided** (2026-12-28): each operation alone runs on every set-up on every push, and the pairs on the two set-ups on release builds only. Those pairs are about
5,200 more tests, about 45 minutes of work on SQLite and over 3 hours on Postgres before they are split across jobs.

## Plan

**Today.** The pairs read a site from `tests/support/operation-site.ts`, made once for each process and copied. It has one language, no workflow, one administrator, and types made through the API. `operation-mixed.ts` (`1049`) has two languages, neither mandatory.

1. **One list of set-ups,** `tests/support/operation-setups.ts`: each says how the site is given it (`CONFIG`, `fill`, who is signed in) and what it refuses, with the words a person is given. `sequenceSite` takes one, and
   keeps a copy of each to begin from.
2. **The rules** (`operation-rules.ts`) learn three things: a workspace that waits for approval isn't live when published by who may not approve it; what is live in each language; and what somebody limited doesn't see.
3. **Each operation alone on every set-up,** `tests/operation-setups.test.ts`, committed failing, then what fails is grouped by cause and fixed.
4. **The pairs on *all at once*,** under `CROMBOLO_TEST_PAIRS`, on release builds only.
5. **The sequences** take a set-up from their seed, one seed in four on the site as it starts. They run each night (`1033`), and the printed steps name the set-up.
6. **The settings test** reads the settings list behind `docs/configuration.md` (`packages/server/src/settings.ts`), and holds each to a set-up or to a list with why not.

**What may break:** an old seed gives other steps once the set-up is drawn from it. The set-up is drawn last, so the steps are as before; the nightly issue's open seeds are closed first.

**Its time:** half of what was reckoned on 2026-12-28 for the pairs, as one set-up is left and not two. Measured and written here.

**Order:** after `1124`, and before `949`, `950` and `953`, which then have the set-ups for nothing. **Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Built after `1124`, so that it is written once, for a site whose Main is read only. Size M.

## Acceptance criteria

- [ ] `938`'s operations, pairs and rules run on each set-up. What a set-up refuses is on a list with the reason a person is given, and a refusal not on
      the list fails.
- [ ] Every operation is tried alone on every set-up, and the pairs on *all at once*. Those on *Main takes changes only from a workspace* are `1124`’s own, on every site. The random
      sequences pick a set-up from their seed.
- [ ] A setting added to `crombolo.config.ts` that changes what may be done has a set-up, or is on a list with why not. A test fails otherwise.
- [ ] The tests are committed failing before any fix. Every fault found is fixed in 0.118.0, here or in a story of its own.
- [ ] Each operation alone runs on SQLite on every push. The pairs, and all of it on Postgres, run on release builds only, with the time they add measured and written here.
- [ ] No new `crombolo` command: nothing a site does changes. `docs/testing.md` says how a set-up is added.
