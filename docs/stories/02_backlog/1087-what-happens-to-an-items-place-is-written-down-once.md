# 1087 — What happens to an item’s place is written down once

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1123, 1124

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

**Tests.** `tests/places-doc.test.ts`, failing first: each name in `OPERATIONS` has a row, each row of the second table ends in one of the three answers, and each test or sequence named exists. It reads no source and no database.

**Risk and upgrade.** None: a doc and a test.

**Size:** M, not S. Twelve operations for three trees, and each row has to be matched to a test.

**Design board approved by the maintainer, 2026-12-30** (version `1798644139-da0b`, https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW): artboard 48, the place clash among a workspace's conflicts. The board's files are its record: build from them.

## Acceptance criteria

- [ ] `docs/places.md` has a table of what each operation does to an item's place: its parent, its order, whether it is in the recycle bin and what it was in, whether it is deleted, and whether it is live. It covers making, moving, ordering, binning, restoring, deleting, copying, publishing, taking down, undoing, importing and taking a change from another site, for pages, media and the Library, and says where one of the three differs and why.
- [ ] A second table says what comes of two that meet on one item: a workspace and Main since it was opened, a change and what was done after it, a file and the site. Each row ends in one of three: one of them stands, both stand, or the person is asked.
- [ ] Each row names the test or kept sequence that holds it. A row that none holds is given one, or is listed as not yet held.
- [ ] Where the product does otherwise than a row, that is listed, and each is settled as a fault with a story of its own or as a row to change. Nothing in `packages/` changes in this story.
- [ ] A pair that can't be said plainly is listed with what could be done about it (refuse the second operation, or ask), each a decision for the maintainer.
- [x] The decision above is recorded here with the maintainer's answer.
- [ ] A test reads the tables and fails for an operation of `tests/support/operations.ts` that has no row.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it adds a doc and a test.
