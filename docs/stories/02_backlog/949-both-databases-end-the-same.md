# 949 — Both databases end the same

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 938, 1124

## Story

As someone who runs Crombolo on Postgres, I want the same steps to leave the same site as on SQLite, so that a fault on one database alone is found by a test.

## Context

Asked for by the maintainer, 2026-12-28, for the stability release. `936` was wrong on Postgres alone: a type’s compositions came back in another order. Each test job runs
one database, so nothing holds the two against each other, and `938`’s pairs run on Postgres on release builds only.

## Plan

**Today.** `1049` wrote what this needs: `wholeSite` and `apart` (`tests/support/whole-site.ts`) read a site with none of a database's own ids, and say how two differ: items, places, order, languages, what is live, times, types, words, files and the bin.
A sequence on Postgres can have a SQLite site beside it (`betweenOf`). Those two sites are given each other's changes; none is given the same steps.

1. **What `wholeSite` leaves out:** open workspaces and what they hold, the changes that can be undone, and who may use what. Read by a second function, as a site that takes another's changes doesn't have the same ones.
2. **The same steps twice:** `tests/support/both-databases.ts` does a pair or a sequence on both and compares. What each site made has a key of its own, so items go by the label `operation-site.ts` gives them.
   Each step's answer is compared too: done or refused, with the same words.
3. **Where:** in the Postgres job, the kept sequences and one pair in eight, chosen by its name, types' pairs among them, as `936` was one of those; and each night one random seed in four on Postgres.
4. **A difference** prints its seed or pair and what differs. One that is meant, such as the order of things made in the same moment, is on a list with why.

**Tests, failing first:** `tests/both-databases.test.ts`: `936`'s fault with its fix taken out, and a difference put there on purpose. It skips on SQLite, so it goes in `docs/testing.md`, “One database only”.

**What may break:** nothing a site does.

**Order:** after `1124`; before `950`, which uses the same reading. **Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Built after `1124`, so that it is written once, for a site whose Main is read only. Size S.

## Acceptance criteria

- [ ] The same steps on both databases leave the same site, or the test fails naming what differs.
- [ ] It fails on `936`’s fault with its fix taken out.
- [ ] The pairs and kept sequences are held so on release builds, and the random ones each night, with the time it adds measured and written here.
- [ ] Every difference found is fixed in 0.118.0, or listed with why it is meant.
- [ ] No new `crombolo` command: nothing a site does changes. `docs/testing.md` says so.
