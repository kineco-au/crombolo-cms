# 941 — A release is tried by others before it is out

**Epic:** B — Packaging and upgrades · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who hosts Crombolo, I want to try a release a few days before it is out, so that what I find is fixed in it and not in the one after.

## Context

Asked for by the maintainer, 2026-12-27, for the stability release: 15 of 0.116.0's faults were found by people who host Crombolo, once 0.115.0 was out.

Read in the code the same day:

- `scripts/publish-packages.ts` already takes `--tag`, `latest` unless told, and `scripts/version.ts` accepts `0.117.0-rc.1`.
- The release workflow runs `release:publish` with no tag, so a candidate pushed today would become `latest` for everybody.
- `scripts/beside-versions.ts` refuses a version that isn't three numbers, so `release:version` stops on a candidate.
- A migration's `release` must be a version that exists (`tests/migrations.test.ts`), and a candidate's migrations belong to the release it leads to.
- An extension's range for Crombolo doesn't take in a candidate unless it says so, as npm's ranges leave them out.

**To decide when it is planned:** how many days a candidate waits; whether a patch release has one; and whether a site may go from a candidate to its
release with nothing to do, which it should.

## Acceptance criteria

- [ ] A tag `v0.117.0-rc.1` publishes every package under npm's `next`, and `latest` stays as it was. A test shows that a candidate can't be published as `latest`.
- [ ] Its GitHub release says it is a candidate, and what the workflow does only for a release isn't done for it.
- [ ] No site is offered a candidate unless it asked for one: not by `crombolo upgrade check`, the back office or the Marketplace.
- [ ] A site on a candidate goes to the next candidate and to the release with `crombolo upgrade`, its migrations run once, and it is tried in CI.
- [ ] The extensions made for the release it leads to run on it.
- [ ] A candidate passes the same CI as a release, and `release:verify-ci` refuses one that didn't.
- [ ] No new `crombolo` command. How a site installs one, and goes back, is in the docs, as is that a candidate isn't for a live site.
- [ ] The release skill, `AGENTS.md` and `docs/packaging-and-upgrades.md` say when there is one and how long it waits.
