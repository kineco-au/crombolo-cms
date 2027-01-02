# 1100 — Three clear runs of the sequences before 0.118.0 is released

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 939, 949, 950, 953, 1124, and every other story of the release

## Story

As the maintainer, I want the random sequences to find nothing three times running before 0.118.0 goes out, so that a release which rewrites where content goes is known not to have broken it.

## Context

Asked for by the maintainer, 2026-12-29, for 0.117.0 (`938`), and moved here on 2026-12-30: 0.117.0 is released without waiting for a clear run.

0.118.0 rewrites the code the sequences try (`1087`, `1088`, `1096` to `1098`, and `1114` to `1155`), so they are its safety net. This is the last story of the release to close.

## Plan

**Today.** The sequences aren't in CI. `.github/workflows/sequences.yml` (`1033`) runs them each night, an hour on each database from a new seed, then ten minutes of stops, all with the second site. By itself it runs only where `main` has changed since a night passed, so three nights
on the same code give one run. *Run workflow* always runs. A sequence that meets a fault on the waiting lists ends there and counts as clear, so a run says nothing while there are any.

1. **Before the first run:** every other story of the release is merged, both waiting lists are empty, the nightly issue is closed, and the full suites have passed on both databases.
2. **Three runs by *Run workflow* on `main`,** each started when the one before has ended, as a second that waits is dropped for a third. Each has a seed of its own, from its number. Each is three times as long as asked.
3. **A fault,** in the sequences or the stops: run again from its seed, fixed, kept by name in `operation-sequences-kept.ts`, and the count begins again. So does any code merged meanwhile; words alone don't.
4. **Then the release,** on that commit and what `release:version` and the notes change.

A night's run on the same commit counts as one of the three.

Nothing is changed in the workflow and no test is added. **What may break:** nothing. **Its time:** a run takes up to two hours, so a day where nothing is found. The last story of the release to close. Size S.

## As it was decided since

- **2027-01-02, the maintainer:** one clean run on each database, on the final code, in place of three. After that a find stops the release only if it loses content, opens access or is a fault 0.117.2 doesn't have. Any other goes into 0.118.1, on the waiting lists under its story, with a line under the known faults where the notes don't cover it.
- **2027-01-02, the maintainer:** no full suite here before the push. CI runs it on both databases on the release commit.

## Runs

On `37d11558d`, 2027-01-02, twenty minutes each, with the second site and the recycle bin:

| Database | Seed | Sequences | Found |
|---|---|---|---|
| SQLite | 627020000 | 4,779 | nothing new |
| Postgres | 628020000 | 1,117 | nothing new |

Some ended at faults already listed under `1078` to `1081`. What came after is words, and the merge into the release's branch.

The runs before them that day found six, and five are fixed: 442321285, 154201940, 998233972, 625020300 and 626020509. The sixth, 625023781, waits under `1078`.

## Acceptance criteria

- [x] Before 0.118.0 is released, with every story in it merged: one run of the sequences on each database finds nothing new, at least twenty minutes each from new seeds, with the second site of `1049`. Their seeds and the commit are written here.
- [x] A find that loses content, opens access or isn't in 0.117.2 is fixed, and the run is made again. Any other is on the waiting lists with its story.
- [x] The runs are with the second site and with the recycle bin, its days passing too (`1155`).
- [ ] The full suites pass on the same code. *(CI on the release commit.)*
- [x] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it is runs of what is there.
