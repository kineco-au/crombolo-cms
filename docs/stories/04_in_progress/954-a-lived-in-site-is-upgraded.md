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

**Decided** (2026-12-28): the site is made anew in each run, by a script working on the earlier release installed as the `beside` jobs install one, so it can’t go
stale. From the last two releases; a third is added only if these find faults. What earlier faults left on real sites is looked for by the people who host
Crombolo, with the damage check, while a candidate waits.

## Plan

1. **The script that lives in a site,** using only what the earlier release’s own `crombolo` and API offer, with what it made listed for the checks after.
2. **Beside `scripts/release-beside.ts`,** on Postgres, and on SQLite with the same script.
3. **After the upgrade:** the damage check, each workspace published or refused with a reason, each approval and schedule, each earlier change undone.
4. **The step for the hosts** in the release skill. Going through a candidate waits for `941`, which isn't in 0.117.0.

**No candidate** (decided 2026-12-29): 0.117.0 goes out at once after the full suites pass (the clear runs of `938` moved to `1100`, 2026-12-30), and what is found later goes into 0.117.1.

## Acceptance criteria

- [ ] A lived-in site of each of the last two releases is upgraded to this one, on SQLite and Postgres, on release builds, with the time it adds measured and written here.
- [ ] After it: the damage check of `940` finds nothing, each open workspace publishes or says why not, each waiting approval and schedule still stands, and each
      earlier change is undone or names what it can’t bring back.
- [ ] What the release notes say an upgrade leaves for a person to do is tried, and is all there is.
- [ ] People who host Crombolo are asked to run the damage check on their sites as the release is announced to them; the release skill says so.
- [ ] Every fault found is fixed in 0.117.0, here or in a story of its own.
- [ ] No new `crombolo` command: nothing a site does changes. `docs/testing.md` and `docs/packaging-and-upgrades.md` say so.
