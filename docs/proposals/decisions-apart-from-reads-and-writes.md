# Decisions apart from reads and writes: long functions for 0.119.0

**Status:** accepted, stories `1186` to `1202` for 0.119.0, built before its other stories; items 11, 15 and 16 are not taken · **Date:** 2026-12-31

`one-place-for-each-rule.md` and `less-to-keep-in-step.md` are about rules written more than once. This is
about the shape of the code that holds them: long functions that read, decide and write in one body, so
that the deciding can only be tried by starting a whole site. Every function was measured, and the longest
were read by four readers at commit `44c7747d4`. All of it was **read, not run**. Where it says *checked*,
a second reading of the lines agreed. Each item can be accepted alone.

## What was measured

26,936 functions in `packages/`, the demo site and `scripts/`, tests left out. A function's *own* lines
leave out the functions written inside it.

| Own lines | Functions |
|---|---|
| 60 or more | 444 |
| 100 or more | 141 |
| 150 or more | 58 |
| 250 or more | 22 |
| 400 or more | 10 |

Two shapes hold most of it.

- **Factories.** `createServer` is 10,243 lines with some 305 functions written inside it; the factories
  of workspaces (4,184), sending changes (4,912), requests (2,608), type files in a workspace (2,206),
  the remote protocol (2,419), the core (1,775) and releases (1,696) are the same shape. What is inside
  isn't exported, so none of it has a test of its own: `createServer` is reached through some 470 test
  files, each starting a site.
- **Long procedures** that read, decide and write in turn: staging a site (859 lines), installing a
  bundle (352 own), staging again (274), planning type files (247), a page's merge (178).

Of the 247 stories since `938`, 37 name `operations.ts`, 35 `change-transfer.ts`, 27 `change-undo.ts`,
24 `documents.ts` (10,983 lines) and 22 `workspaces.ts`.

## The shape proposed

**Read, decide, write.** The top-level function keeps the order, the transaction, the locks and every
read and write. What it decides between is a function of what was read, written at the top of a file,
exported and tried with a table of cases and no site. Nothing changes for people: each step is a commit
that passes alone, with the present tests unchanged and the table added.

It is not a rule that a function be short. A flat table of routes, an ordered start-up, a list of
columns and a migration are long and fine, and are listed under "Left as they are".

The readers judged, from samples, that a fifth to a quarter of what is written inside the factories
decides without reading or writing, and as much again needs only a value or two passed in. Those are
estimates.

## The list, best first

| | What | Where | Size | Goes with |
|---|---|---|---|---|
| 1 | The options and refusals of a remote import, then its five steps | `remote.ts` | S, then M | `1179` |
| 2 | Settings read through one set of parsers, in five steps | `config.ts` `configFrom` (511 lines, 183 branches) | M | `1180` |
| 3 | What a bundle may carry, and one maker of findings | `load.ts` `loadBundle`, `check.ts` | S, S, then M | before `1095` |
| 4 | A type built from its file, apart from saving it | `sync.ts` `syncOnce` | M | not `1183` |
| 5 | A page's merge decided from what was read | `documents.ts` `#mergePage` | M | not `1088` |
| 6 | Which fields a staged page takes, and whether it is published | `change-transfer.ts` `stagePage`, `stageInto` | S, S, S | `1095` for the rest |
| 7 | What an approval does, the views, and marks written once | `workspace-requests.ts` | S, M, M | `1173` for the publish |
| 8 | Merging one type file, then the plan in four steps | `workspace-schema.ts`, `planOver` | S, then M | `1183` |
| 9 | What staging again would lose, and the order it leaves | `staging-again.ts` `stageOn` | S | `1185` for the writes |
| 10 | Whether a person may write these values, and one file for the actions on an item | `workspaces.ts` | S, then M | `1184` |
| 11 | One collector for what a change holds, and one maker of a page's row | `workspace-merge-run.ts` | S to M | `1105` |
| 12 | `server.ts` by its seams: media, back-office pages, page answers, handlers by family, middleware | `server.ts` | S, M, S, M, L, M | `1091`, `1184` last |
| 13 | Extensions started and stopped while the site runs | `core.ts` | S, then M | `1182` |
| 14 | `documents.ts` as modules behind the one class | `documents.ts` | M, a commit each | `1088`, `1093` for the rest |
| 15 | A command's words apart from its work, and models for two screens | `cli/src/commands`, the plugin | S each | `1177` |
| 16 | The smaller ones: seed files, the undo's places, status, a site's file | several | M, S, S, S | `1095`, `1103` |
| 17 | A test that keeps long functions from coming back | `tests/` | S | — |

**1. A remote import.** `applyOptions`, the refusals (pure, given what the bundle carries) and the three
answers come out first, then `applyBundle` (202 lines, nesting 5) becomes receive, read, refuse, check or
install, answer. After that the jobs, the bundles and the trust rules are a file each behind one small
object for who may do what. The smallest first step of all, and it mends the first fault below.

**2. Settings.** `configFrom` is nearly pure already and has tests without a site. It becomes read the
environment, merge, check, work out what follows from the rest, resolve paths. One parser for numbers,
one for on and off, one for lists: splitting a list is written 12 times.

**3. Bundles.** `manifestProblems(manifest)` out of `loadBundle`; "the file must be here" is written six
times. In `check.ts`, one maker of findings (the subject line is written 11 times), then the comparison
of values out of `threeWayPlan`, which `1095`'s plan stands on.

**4. Type sync.** `syncStep` (skip, refuse or apply) and `builtType`, which gives the type with its keys
and what was revived, renamed and retired. It writes nothing today, so the risk is low. The best of the
large ones.

**5. A page's merge.** `readPageMerge` gives one plain object and `pageMergeOf` the fields. The rules for
a page made in the workspace, one with a twin and an ordinary one are a table. Today nothing tries the
comparison without a database.

**6. Staging a change.** `fieldsToTake` and the publish decision out of `stagePage`; the record and the
notes out of `stageInto`; `siteDifference` out of `stageSite`, which is free of reads already but is a
closure. The loops stay as they are until `1095` and `1185`.

**7. Approvals.** `whatApprovalDoes(request, release, until, now)`: publish now, schedule or wait. Then
the two views as builders beside `standingOf`, and the marks, where a loss's mark is written twice.

**8. Type files in a workspace.** Four merge functions that capture nothing move to a file with a table.
`planOver` becomes read, merge each file, cost, refuse, and its nesting goes from 4 to 2. `laid`, the
files of workspaces published before it in the same publish, is passed in and not captured.

**9 and 10.** Small first steps in the two files with the most faults after `change-transfer.ts`. In
`workspaces.ts` the route table (1,548 lines) is fine; the publish page's reader (106 lines in a route)
becomes a builder.

**11. What a change holds.** "One item for each path" is written five times with three behaviours, and a
page's row from the event's marks four times here and four elsewhere.

**12. `server.ts`.** Its wiring and route tables (about 2,300 lines) are fine. Media serving is the
cleanest seam, about 220 lines. The ways into a workspace, about 800 lines, go last, after `1184` and
`1091`, as the order of its gates is a security rule.

**13. The core** is an ordered start-up, and most of its length is fine. `extensionStep(state, running,
wanted)` decides stop, unmount, restart, start or leave.

**14. `documents.ts`.** Separate repositories would be hard, as its parts share the workspace, the
transaction and the read-ahead. Functions the class calls are the pattern already (`workspace-places.ts`,
`binned-from.ts`). Schedules, clearing old versions, deleting a node's rows and storing values first.

**17. Keeping it.** A test that lists each function of 150 own lines or more with its length, and fails
where one grows or a new one appears. The list only shrinks.

## Only with a story already planned

Splitting these first would mean doing it twice.

- Undoing an import (`revert.ts`, 305 and 182 lines): `1103` replaces it.
- Applying a bundle (`import.ts`), installing one (`bundle-install.ts`) and staging a site: `1095`.
- The publish's `apply` (238 lines): `1088` and `1093`.
- Scheduling (`workspace-go-live.ts`): `1174`, `1175`.
- Media and Library operations: `1093`.

## Left as they are

Route tables and wiring; `applyOf`, an ordered sequence; `#load` and `deleteNodeRows`, long for their
columns and tables; `exportBundle`; the factory of page comments, which is many short functions; the
workflow designer's stage, whose rules are in a model already; migrations.

## Faults found on the way

Read in the code. Each needs a test that fails first. Three more touch who may do what and are not
written here.

- A remote import whose options aren't JSON is taken as having none, so one sent as a check is imported
  (*checked*; `remote.ts`, where `remote-members-file.ts` answers 400).
- A setting that takes a number accepts text that is none, where `positiveNumber` refuses others; and
  some switches are on for anything but `false`, so `=0` turns them on (*checked* for the first).
- Whether a page is still used looks for its key without dashes in short values of other workspaces and
  not of Main, so a page in use could be staged for deletion (*checked* that the two differ).
- Approving a loss whose title is over 255 characters would fail on Postgres: one of two places cuts it
  (*checked*).
- A parent's order is recorded from its first 10,000 children in three places and from all of them in
  another (*checked*).
- A check of a site import stages into a new workspace and the real run into the one named, so the check
  can miss conflicts. With `1106`.
- A failure while a file is received, a full disk among them, is answered as too large.
- The answer on whether a push is allowed leaves out workflows, so it can say yes to one that is refused.
- A release finds the workspace a blocker is about by its name in the sentence.
- Two functions compare versions and split them differently.

## Recommendation

**Accepted by the maintainer, 2026-12-31:** what is recommended here, and items 12 to 14 whole, as stories built first in 0.119.0: "it's just refactoring", and with the tests passing after it the other stories should be easier. Item 17 is `1186`, at 150 lines; 1 to 5 are `1187` to `1191`; the first steps of 6 to 10 are `1192` to `1196`; 12 is `1197` to `1200`; 13 is `1201`; 14 is `1202`. The stories they go before wait for them. What follows is as it was proposed.

For 0.119.0: **1, 2, 3, 4, 5** and **17**, with the first steps (S) of **6, 7, 8, 9** and **10**, which
are in the files with the most faults and are small. **11** goes with `1105`. **12, 13** and **14** are
large and change nothing people see, so a seam at a time, behind the stories that need those files.
**15** and **16** when their files are next opened.

0.119.0 has 37 stories already. This adds six of size M and six of size S if taken as recommended.

## Open decisions

1. Whether the test of item 17 is wanted, and at what length.
2. Whether a story that opens one of these functions must leave its decisions apart, as a rule in
   `AGENTS.md`, or only where a story here says so.
3. Which of the faults go into 0.118.0.

## Not looked at

The demo site, the scripts, the extensions' packages, `render`, `api-delivery` and `delivery-client`
were measured and not read. How much faster the tests would be was not measured.
