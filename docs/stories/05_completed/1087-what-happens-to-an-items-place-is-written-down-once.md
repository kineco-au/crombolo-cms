# 1087 — What happens to an item’s place is written down once

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1119

## Story

As a developer, I want one table that says where an item is after anything is done to it, so that a fix or a new operation is held to a rule that is written down, and not to the code as it happens to be.

## Context

Part 1 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md), accepted by the maintainer 2026-12-30. Of the 124 stories of 0.117.0 that fix a fault, 73 are about where an item is and what state it is in after two things have happened to it. About 32 files read what a workspace did to an item's place, each with conditions of its own, and the rule itself was several times found to be wrong in the tests.

This story writes the rules and changes nothing in the product. `tests/support/operation-rules.ts`, `operation-pairs.ts` and `operations.ts` already say most of it, and 123 sequences are kept by name against them.

Not to be started before 0.117.0 is out.

**The decision, answered 2026-12-30: asked (see the plan).** Where a workspace and Main have both changed an item's place and no answer is plainly right:

| | Asked | Worked out, as today |
|---|---|---|
| What people see | A question at the publish, as for a field changed in both | Nothing, unless it can't be done |
| The table | A short row: ask | A row for each case, with its answer |
| Risk | More questions than people want | An answer nobody expected, as in `1021`, `1054` and `1086` |

**After Main is made read only.** `1114` to `1125` are built first ([`no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md)), so the table is written without a draft in Main, a state that is going.

## Plan

**Planned again, 2027-01-01,** against the release as built and `1119`'s branch, by reading. Where this differs from what is below, this stands.

- **When.** After `1119` and before `1302`, whose cases are this table's rows for an undo. It waits for neither `1123` nor `1124`. The table is of a Main with no draft, with one note for what an upgraded site may still hold until `1123` (0.119.0).
- **What has changed in the code.** About 40 files read the kinds of row, where the same search gave 35 when this was first planned. There are 13 operations, as restoring and restoring elsewhere are two, and 251 kept sequences. A row also keeps where an item was put for access (`target_keys`, `1272`), and a Library folder restored or deleted has a row. What an undo puts back in the bin is kept with the undo's change, where `placesIn` doesn't see it.
- **First table, added:** a column for the item's name, as a free name is taken on a restore and given back by an undo (`1312`). Rows for an undo asked for and then published, an undo done at once, the bin clearing itself, a workspace set for a time, and a Library folder deleted with what is in it (`1273`). What still writes to Main directly is named.
- **The test** reads `OPERATIONS` and a short list of these other steps, so that none goes missing unseen.
- **A row names a kept sequence, not the id of a pair,** as `1124` changes those ids. One held only by a step straight in Main is marked so, which is a list for `1124`.
- **Where to look first for a row the product doesn't keep,** each read and not tried:
  1. An item binned or deleted in a workspace that another has moved since. `planPending` compares the parent for a move only, `docs/workspaces.md` says it is named, and the tests' model passes over it.
  2. A Library folder whose deletion waits, moved in Main meanwhile.
  3. An order beside something the same workspace bins.
  4. An undo that puts something back in the bin, beside another change of the same branch.
- **Size:** still M. About 40 to 50 rows in the second table, for three trees.

**In the code today**

- A workspace keeps what it did to a place as rows of **six** kinds, not four: `move`, `sort`, `trash`, `delete`, `orphaned` (what it was in is lost) and `gone` (Main deleted it). About 32 files read them, not twelve.
- The rules are partly written down: `docs/workspaces.md` for a workspace and Main, `docs/changes.md` for an undo, `tests/support/operation-rules.ts` (`asPublished`, `reordered`, `putBack`, `asUndone`) and the `meant` of each of the twelve in `operations.ts`. 131 sequences are kept by name.
- The decision above says that today's answer is worked out and people see nothing. For a place it is mostly a refusal: `planPending` (`packages/content/src/workspace-merge.ts`) stops the publish with *was moved in Main since* or *was changed in Main since*, and there is no choice to make. Only a workspace set for a time is asked, with *mine* or *theirs* for `@place` and `@deleted` (`settlePlan`). Two orders are worked out: the workspace's stands, with a note (`1027`).

**What is done**

0. **Since `1150` to `1155`** (decided by the maintainer, 2026-12-30: the recycle bin is a list, not a place), an item in the bin has one row for all but two operations, *refused*: only restoring it and deleting it for good do anything (`1150`, `1151`). That it goes by itself is a row (`1152`), and so is a workspace’s change to what goes. No row says where something is within the bin but “with what it was deleted with”.
1. After `1123` **and `1124`**, which rewrites the pairs and sequences the rows name. The second table is then of two workspaces published in turn.
2. `docs/places.md`, first table: a row for each of the twelve operations, a column for each fact, and a note where a tree differs.
3. Second table: a row for each pair of place changes that can meet on one item, or on an item and what it is in. Take the answers from the two docs, then the model, then the code. Where they disagree, that is the list of the fourth criterion.
4. Name the test or kept sequence in each row. Put `1141`'s answers in.

**Decided by the maintainer, 2026-12-30: ask.** Where two workspaces moved one item to different places, or one binned or deleted what the other moved or changed, the publish asks which to keep, with the same two answers a field has. Everything else stays as it is, two orders among them. `1088` builds it. A place then shows among a workspace's conflicts: that row is drawn on a design board and approved first.

On the command line it is a conflict like any other, with no new command: `workspace conflicts` lists it as `<key>#@place` or `<key>#@deleted`, with both places by name, `workspace resolve` answers it with `--mine` or `--theirs`, and `workspace publish` without an answer publishes nothing and exits with the code for conflicts. `publish --at` keeps `--settle`.

**Decided by the maintainer, 2027-01-01: one question,** where a workspace bins or deletes what another has moved since (row M8 of `docs/places.md`). It says where the item went: “Offers was moved to Shop. Delete it anyway?”. Yes bins it from where it is now. No keeps it there, as Main has it, and the workspace's deletion goes. To somebody who may not open *Shop* it is “moved elsewhere”, with no name. The sentence is provisional. `1302` builds it, for 0.118.0.

**Decided by the maintainer, 2027-01-01: both answers,** where a workspace moved or changed what another has deleted for good since (row M6). The publish names it. *Theirs*: it stays deleted and the work here on it is not published, as today. *Mine*: the item is made again, with the workspace's edits. In 0.118.0 it stays as it is today. `1088` holds it, with what has to be settled first.

**Decided by the maintainer, 2027-01-01: it goes, and the answer says so,** where a Library folder was moved or renamed while its deletion waited (row M31). It goes from where it is now, under the name it has now: “The folder "Testimonials" is now called "Quotes". It will still be deleted.”, or “was moved to …”, with no name of a place the person may not open. It differs from M8 on purpose: pages, media and Library items ask, a folder doesn't. `1302` holds it.

**Tests.** `tests/places-doc.test.ts`, failing first: each name in `OPERATIONS` has a row, each row of the second table ends in one of the three answers, and each test or sequence named exists. It reads no source and no database.

**Where the product does otherwise than a row,** found by running it on SQLite, 2027-01-01. Each has a story:

| Row | What it does today | Settled in |
| --- | --- | --- |
| U4, U6, U16, U17, U18, U20, U23 | An undo leaves something out of the recycle bin, in another order, or refuses | `1302` |
| M8 | Bins or deletes it from where another moved it, and says nothing of the move (pages, media and Library items, six cases) | `1302`, which asks |
| M31 | The folder goes from where it is, under its new name, and nothing is said | `1302`, which says so |
| M6 | One answer, *theirs* | `1088`, which gives both |
| U14, T4 | As the rows say | `1312`, `1313` |

For the maintainer, as no rule of ours decides it: a branch undone after one item of it was moved out since is undone for pages and media, and refused for the Library (U30, U31). `docs/places.md` ends with what could be done.

**Risk and upgrade.** None: a doc and a test.

**Size:** M, not S. Twelve operations for three trees, and each row has to be matched to a test.

**Design board approved by the maintainer, 2026-12-30** (version `1798644139-da0b`, https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW): artboard 48, the place clash among a workspace's conflicts. The board's files are its record: build from them.

## Acceptance criteria

- [x] `docs/places.md` has a table of what each operation does to an item's place: its parent, its order, whether it is in the recycle bin and what it was in, whether it is deleted, and whether it is live. It covers making, moving, ordering, binning, restoring, deleting, copying, publishing, taking down, undoing, importing and taking a change from another site, for pages, media and the Library, and says where one of the three differs and why. (20 rows.)
- [x] A second table says what comes of two that meet on one item: a workspace and Main since it was opened, a change and what was done after it, a file and the site. Each row ends in one of three: one of them stands, both stand, or the person is asked. (114 rows.)
- [x] Each row names the test or kept sequence that holds it. A row that none holds is given one, or is listed as not yet held. (Given one here: `tests/beside-a-branch-that-goes.test.ts`, and S3’s in `tests/content-locked.test.ts`.)
- [x] Where the product does otherwise than a row, that is listed, and each is settled as a fault with a story of its own or as a row to change. Nothing in `packages/` changes in this story.
- [x] A pair that can't be said plainly is listed with what could be done about it (refuse the second operation, or ask), each a decision for the maintainer.
- [x] The decision above is recorded here with the maintainer's answer.
- [x] A test reads the tables and fails for an operation of `tests/support/operations.ts` that has no row. (`tests/places-doc.test.ts`.)
- [x] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it adds a doc and a test.
