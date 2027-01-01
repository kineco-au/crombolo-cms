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

## Acceptance criteria

- [ ] Before 0.118.0 is released, with every story in it merged: three runs of the sequences in a row find nothing, each at least twenty minutes on SQLite and twenty on Postgres from new seeds, with the second site of `1049`. Their addresses and the commit are written here.
- [ ] Any fault, in Crombolo or in the rules, is fixed and starts the count again; none is put on the list, and `operation-pairs-waiting.ts` and `operation-second-waiting.ts` are empty when it starts.
- [ ] One of the runs on each database is with the second site and with the recycle bin, its days passing too (`1155`). A fault it finds in a restore carried to another site is `1153`’s, in 0.119.0: it gets a line under the known faults of the release notes and doesn’t start the count again, unless something is lost by it, which is fixed.
- [ ] The full suites pass on the same code.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it is runs of what is there.
