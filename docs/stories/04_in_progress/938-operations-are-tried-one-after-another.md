# 938 — Operations are tried one after another

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.117.0
**Depends on:** 892, 926, 930, 931, 934, 935

## Story

As someone who runs a site on Crombolo, I want what people do in several steps to work as well as each step does alone, so that nothing is lost or
shown to the wrong people because of what was done just before.

## Context

Asked for by the maintainer, 2026-12-27. `892` tries every operation of a workspace on an item made there, on one of Main's and on one of Main's
changed there; `926` does so with a draft waiting in Main. Each is one operation from a prepared start. Two in a row are tried only where somebody
thought of them, and several of 0.116.0's faults needed that:

| Story | What was done, in order |
|---|---|
| `933` | A type deleted and made again by its name, then another workspace changes a type and publishes: the page's fields were emptied in Main |
| `934` | A page binned in Main with what is below it, one of those deleted for good, then the first undone: that one was lost, unsaid |
| `935` | A page moved out of a binned branch in a workspace, then published: refused |
| `937` | A Library folder binned, then an import into it: the folders it made were in no list |

**Decided** (2026-12-27):

- For 0.117.0; every pair first, longer sequences made at random second.
- The pairs run on SQLite on every push, and on Postgres on release builds only.
- Every fault found is fixed in 0.117.0. One too large for this story has a story of its own in the same release.
- A sequence that fails stops a release, from the first. They run for ten minutes on release builds, in a job of their own.

**How many:** 12 operations in pairs, on the item, its parent or its child, for pages, media and the Library, in Main and in a workspace, is about 2,600. At
the speed of like tests in CI, about 0.5 s each on SQLite and 2.2 s on Postgres, that is about 22 and 95 minutes of work before it is split across jobs.

**What a sequence is judged by.** Nobody writes the answer for each, so rules that hold after any of them are checked:

- Nothing changes in Main, or in another workspace, until a workspace is published.
- Once published, Main reads as the workspace did, but for what Main changed since and was asked about.
- An undo puts back what was there before, or names what it can't.
- Text, a file or an item goes only where the operation says so.
- Nobody can open what they could not before, unless an operation on who may see it gave it.
- An operation works whole or is refused with its reason: never a server error, and nothing half done.

**Pairs.** One operation, then another on the same item, on what is above it or on what is below it. The operations: make, change, publish, unpublish,
move, copy, sort, bin, restore, delete for good, undo and import into, and for types a field removed, added again, renamed or moved; for pages, media
and the Library's items and folders. A pair that makes no sense is on a list with why, as `WORKSPACE_OPERATIONS` holds what isn't tried.
Two steps on the same item are also tried across places: the first in a workspace and the second in Main, and the other way round, then a publish.

**Longer sequences.** Five to ten operations, chosen by a seed, across Main and two workspaces. A failure prints its seed and its steps, and the steps
are cut down to the fewest that still fail.

**Not covered:** the back office's own screens, which the browser tests try. "Publish with descendants" failing
from the back office alone, found by CI on 2026-12-27, is one of those.

## Plan

1. **The rules,** on `892`'s helper, each proved by a fault put there on purpose. New in it: undo, who may open what, lost text, and nothing half done.
2. **The operations,** one list saying how each is done, what it needs first and what it is meant to change; pairs and sequences both read it. Pairs in Main
   first, committed failing, then what fails is grouped by cause and fixed.
3. **Pairs in a workspace and across places,** then types: a field removed, added again, renamed or moved, and a type deleted and made again.
4. **The four sequences in the table,** shown to fail with their fixes taken out.
5. **The sequences,** the script that runs a seed again, and `docs/testing.md`.

A rule too strict fails on what was decided on purpose, such as an undo that brings a page back as a draft: those are listed with their story's number.
The size of 0.117.0 isn't known until step 3 is done, so the maintainer is told the count then.

## Acceptance criteria

- [x] The rules above are one helper, used by both kinds of test. A test of each rule shows it failing on a fault put there on purpose.
- [x] Every pair is tried in Main, and in a workspace that is then published, or is on the list with why not. An operation added without its pairs
      fails the suite.
- [x] Pairs on the same item are tried across a workspace and Main, in both orders, then published.
- [x] The four sequences in the table are among them, and each fails with its story's fix taken out.
- [ ] The tests are committed failing before any fix. Every fault found is fixed in 0.117.0, here or in a story of its own.
- [x] Sequences run from a seed, so the same seed does the same steps. A failure prints the seed and the fewest steps, and is kept as a test by name.
- [x] Every pair and sequence ends with the content damage check of `940` (`expectUndamaged`), and fails on anything it finds.
- [x] The pairs run on SQLite on every push and on Postgres on release builds, with how long they add measured and written here.
- [x] The sequences run with a new seed each time. Built to run on release builds and stop one that fails; taken out of CI by the maintainer, 2026-12-30, for a run each
      night (`1033`).
- [ ] Before 0.117.0 is released, with every story in it merged, the full suites pass on SQLite and Postgres. The faults known and moved to 0.118.0 by the maintainer on 2026-12-30 (`1078` to `1082`, `1113`, and a page's time between two sites, which goes in `1122`) wait on the list with their sequences, and the release notes name each. No clear run of the random sequences is waited for: asked for on 2026-12-29 as three in a row, made one on 2026-12-30, and moved whole to 0.118.0 (`1100`) by the maintainer the same day.
- [x] No new `crombolo` command: nothing a site does changes. A script here runs a seed again, and `docs/testing.md` says how.

## Implementation

- **The rules** (`tests/support/operation-rules.ts`) read a site as Main, a workspace and a visitor have it. `tests/operation-rules.test.ts` shows each failing on a
  fault put there on purpose, and silent without it.
- **The operations** (`tests/support/operations.ts`) say how each is done, what it needs first and what it is meant to change. `tests/operation-pairs.test.ts` holds the
  list to the Management API's own writes, and makes every pair from it, so a new operation is paired with all the others.
- **The pairs** (`operation-pairs.ts`, `operation-type-pairs.ts`): 2,944 are tried, each from a copy of a site made once for each process
  (`operation-site.ts`). `whyNot` says why each of the others isn't, with the story that decided it.
- **The four sequences** are in `tests/operation-sequences.test.ts`. Each was run with its fix taken out, and failed: `933`'s by the page's fields read as empty, `934`'s
  by the page that is gone, `935`'s by the publish that is refused, `937`'s by the import that is let in.
- **Longer sequences** (`operation-sequences.ts`): a seed gives five to ten steps on pages, media or the Library, in Main and two workspaces, most on what an earlier
  step touched. A step names what it is done to by its name or by the step that made it, so it still stands when others are taken out. `bun run test:sequences`
  goes from seed to seed, cuts down what fails and prints each cause once (`tests/operation-seeds.test.ts`). **Types are not in them,** only in the pairs.
- **What a seed found** is kept by name in `operation-sequences-kept.ts`, and runs with the suite on both databases.
- **What waits** (`operation-pairs-waiting.ts`) lists the pairs and kept sequences that fail and the story each waits for, or what is wrong where it has none yet. One
  that no longer fails so fails the suite, and so does a new fault in one that waits. A sequence that meets a fault on the list ends there, and is no failure: until those
  stories are done, what lies behind them isn't seen.
- **In CI** the pairs run on SQLite on every push, and on Postgres for a release (`CROMBOLO_TEST_PAIRS`). The longer sequences
  are run each night, not in CI (`1033`).

**What it found.** The pairs: 322 failed when they were first tried, for `943`, `972`, `984`, `998` and `1010` to `1017`; those of the stories done since are off
the list. The sequences: 20 more causes that no pair shows, in over 60,000 sequences, about 1,000 of them on Postgres. `1011` put two of them right, and `1021` to
`1024` hold the other 18.

**It isn't quiet yet.** Each fix lets sequences go further, and they find what lay behind it: once `1011` and `1012` were in, five minutes with new seeds found ten
failures, the next five minutes seven, and the next seven more, in 10,458 sequences. Those last (seeds 1101192, 1102775, 1102903, 1105491, 1106215, 1107594 and
1109902, on SQLite) are not sorted into faults of Crombolo and of the rules, nor on the list. Until the causes on the list are fixed, a release's ten minutes may well find another, and stop it.

**How long it takes.** Run here on SQLite, the pairs, their rules and the kept sequences take about 450 seconds of one process's time, half of it the types'. CI's times are
worked out from that and from files timed in both places, not measured there: about 13 minutes of work on SQLite, shared by eight processes, which takes the longest
of CI's four SQLite shards from 17.7 to about 18.8 minutes. On Postgres a release's longest shard would go from 43.9 to about 54 minutes. The first run in CI will say.

**The second site (`1049`)** halves how many sequences are tried. Measured here with two processes from the same seeds: in five minutes on SQLite 1,619 with it and 3,161 without;
in six on Postgres 423 and 809. So a release's job runs 20 minutes, not ten, on each database. A seed that meets
a fault that waits for its story ends there, so it is measured again once those are fixed. The kept sequences and rules of the second site add 22 seconds of work to the suite on SQLite and 115 on Postgres.

**What is left, 2026-12-30.** One criterion can't be ticked as it is written: *every fault found is fixed in 0.117.0*. The maintainer moved `1078` to `1082`, `1113` (now `1150`) and a page's times (`1122`) to 0.118.0, and `1145` was found after. All of them wait on the list with their fewest steps. The story closes when
those are fixed, or when the maintainer changes that criterion. The clear runs of the random sequences went to `1100` in the same way.

**Five minutes of random sequences on each database, 2026-12-30,** with everything merged. Postgres, from seed 496316740: 454 sequences, nothing new. SQLite, from seed 995634721: 5,554 sequences, nine causes that aren't on the list, none sorted into a story yet:

- Six are of `1145`'s kind: a draft in Main that was never sent, then the same page changed or taken down in a workspace. Seeds 995635327, 995635956, 995636372, 995636335, 995636559 and 995638648.
- Two others are found by the second site: 995635344 (put in order in a workspace, what it is in binned in Main, and moved in the workspace) and 995637027 (one page written in two workspaces, one of which bins the page above it).
- **Fixed by `1159`,** and a kept sequence since. One showed on one site alone, 995638129: `one workspace: sort Below`, `one workspace: undo Below`. Undoing Below leaves the other pages the places the workspace gave them. Below and Newer then seem to share a place, and the publish has Newer first where Below was expected. The cause was read, not proven. An older run found the same steps
  (seed 10867).
