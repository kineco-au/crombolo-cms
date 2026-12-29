# 1049 — The random runs carry each change to a second site

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 938, 1043

## Story

As somebody who runs two copies of a site, I want what is tried on one site carried to another and the two compared, so that what differs is found by a test and not by me.

## Context

Asked for by the maintainer, 2026-12-29, once six faults of this kind had been reported by people who host Crombolo in a day (`1040`, `1041`, `1043`, `1044`, `1045`, `1048`). It takes back part of what was left to `1029` earlier the same day.

The pairs and sequences of `938` try operations on one site. `1043` carries every two operations done to one item in one workspace. Changes carried one after another, on different items, or made in Main are tried by nothing.

**The rule:** once everything is carried, both sites are the same, or Crombolo has named what is different.

## Plan

1. **A second site in the sequences.** It starts as a copy of the first. Each change of the first, a workspace’s publish or an edit in Main, is staged and published there in order, by the same requests a person’s site makes. At the end the two are compared: items, places, order, languages, what is live, drafts, rules, times, types, dictionary and the bin.
2. **One that isn’t a perfect copy:** on the other database where the run has both; with its languages, types and items under other ids, and read in another order; with things of its own in its bin.
3. **Nothing left out unsaid:** each item of a change is applied, refused or named in the answer. One that is none of these fails the test.

What is meant to differ is a list of rules, each with the story that decided it, such as `430` (a deletion for good arrives in the bin). It is not a list of faults.

Edits made on both sites, and a different release on each, stay with `1029`.

## Acceptance criteria

- [ ] The sequences carry each change to a second site and compare the two at the end. A failure prints the seed and the fewest steps, and is kept as a test by name.
- [ ] The faults of `1040`, `1041`, `1043`, `1044`, `1045` and `1048` are each found by it, or by the test of `1043`, with their fix taken out.
- [ ] A run from SQLite to Postgres and one from Postgres to SQLite are among them, on release builds.
- [ ] Each rule of what may differ names its story, and a test shows it failing on a fault put there on purpose.
- [ ] How long it adds is measured and written in `938`. The ten minutes of a release are lengthened if fewer sequences are tried than before.
- [ ] Each fault found is a story of its own in 0.117.0.
- [ ] `docs/testing.md` says how a seed is run again with its second site.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
