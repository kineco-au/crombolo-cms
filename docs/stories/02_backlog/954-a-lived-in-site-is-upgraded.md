# 954 — A lived-in site is upgraded

**Epic:** B — Packaging and upgrades · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 940

## Story

As someone upgrading a site that has been in use, I want the upgrade tried on a site like mine, so that what was open, waiting or already done still works afterwards.

## Context

Asked for by the maintainer, 2026-12-28, for the stability release. The `beside` jobs run a release next to the ones before it (`601`), on a site made for the purpose. Upgrade
tests start from a new site with one thing prepared. Several of 0.116.0’s stories say what an upgrade leaves as it was: a workspace opened before, a removal accepted
before, a move made before, a change that can only be undone by hand.

**A lived-in site has:** open workspaces with edits, moves and deletions; one sent for approval, one approved and one scheduled; changes that can be undone, from
imports, publishes and work by hand; things in each recycle bin; types changed since their pages were written; and people limited to folders and languages.

**To decide when it is planned:** whether such a site is made anew on the earlier release in each run, as the `beside` jobs install one, or kept as saved copies
of each release’s database. Made anew it can’t go stale; a saved copy can hold what an earlier release’s faults left behind.

## Acceptance criteria

- [ ] A lived-in site of each of the last three releases is upgraded to this one, on SQLite and Postgres, on release builds.
- [ ] After it: the damage check of `940` finds nothing, each open workspace publishes or says why not, each waiting approval and schedule still stands, and each
      earlier change is undone or names what it can’t bring back.
- [ ] What the release notes say an upgrade leaves for a person to do is tried, and is all there is.
- [ ] The same site is taken through `941`’s candidate and on to its release.
- [ ] People who host Crombolo are asked to run the damage check on their sites while a candidate waits; the release skill says so.
- [ ] Every fault found is fixed in 0.117.0, here or in a story of its own.
- [ ] No new `crombolo` command: nothing a site does changes. `docs/testing.md` and `docs/packaging-and-upgrades.md` say so.
