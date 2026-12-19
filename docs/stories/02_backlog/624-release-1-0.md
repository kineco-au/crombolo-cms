# 624 — Release 1.0

**Epic:** B — Packaging and upgrades · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 275, 277, 581, 596, 600, 602, 613, 617, 618, 619, 620, 621, 622, 623, 625, 626, 636, 642, 643, 644, 645, 646, 650

**Also waits on:** the stories of [approvals per workspace](../../proposals/approvals-per-workspace.md),
accepted 2026-12-19 as 1.0 work; their numbers join the line above once they are cut.

## Story

As the maintainer, I want 1.0 to be a release that has already been running, so that its promise is
made about something proven.

## Context

Read 2026-12-16:

- **43 releases went out between 23 November and 16 December.** Nothing has yet stood still long
  enough to show what breaks in use.
- **The scripts have no release candidates.** Publishing tags npm `latest` unless told otherwise, the
  image job always pushes `:latest`, and `beside-versions.ts` reads only `x.y.z`.
- **No site run by somebody else is known to this repository.**

## Decisions to make before starting

1. **Whether a site we do not run must be live on the candidate first.** Recommended: yes, one at
   least, as it finds what our own sites cannot.
2. **How long the candidate stands.** Recommended: two weeks. A fix that changes what story `618`
   promises starts them again; any other does not.
3. **What a candidate is.** Recommended: the last 0.x release, frozen. It needs no new tooling, and
   1.0 is then that code with its version changed.

## Plan

1. **Freeze.** Once every story above is done, a 0.x release is named the candidate in its notes.
   From then only fixes land on `main`.
2. **Run it:** on the site about Crombolo (`617`), and on the outside site.
3. **Upgrade to it** from 0.102 with real content: a copy of each site willing to give one, on SQLite
   and Postgres, then a restore from the backup taken before.
4. **Read the docs as a newcomer:** each walkthrough (`613`) followed against the candidate on a clean
   Mac and a clean Linux machine.
5. **Cut 1.0** with the `release` skill. Its notes are for somebody new to Crombolo as well as
   somebody upgrading.
6. **Afterwards:** `docs/roadmap.md`, the README's "in active development", and where 1.1 begins.

**No CLI command:** the release has its own.

## Acceptance criteria

- [ ] Every story this depends on is done.
- [ ] The candidate stood for the time decided, with no change to what is promised.
- [ ] The outside site, if decided, ran on it for that time, and what it found is fixed or a story.
- [ ] An upgrade from 0.102, and going back by restoring the backup, worked on both databases.
- [ ] 1.0's migrations are declared `compatible`, and it was tried beside the candidate.
- [ ] No high or medium security finding is open.
- [ ] The accessibility sweep (`bun run docker:test:accessibility`, story `275`) was run on the
      candidate in all three themes, with no serious or critical finding. It runs once per major
      release: this time for 1.0, next when 2.0 is prepared.
- [ ] 1.0.0 is on npm and as an image, and the site about Crombolo runs it.
