# 1088 — A workspace reads an item’s place from one module

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.119.0
**Depends on:** 1087, 1141

## Story

As a developer, I want a workspace's view of the tree and its publish to ask one module where an item is, so that a rule is changed in one place.

## Context

Part 1 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). What a workspace did to an item's place is kept as rows of six kinds (move, order, bin, delete, lost its place, gone from Main), and about 32 files read those kinds: `workspace-merge-run.ts` in nineteen places, `documents.ts` in nine. `workspace-places.ts`, `child-order.ts` and `binned-from.ts` are a start on one module, made one fault at a time.

The module gives the place after an operation, and `merge(before, mine, theirs)`, which gives a place or a question. It implements the tables of `1087` and nothing else. The rows a workspace keeps stay as they are, so a workspace open across the upgrade needs nothing done to it.

Moving, ordering, binning and deleting are still written three times, for pages, media and the Library (`1093` makes them one). The module is told the kind and asked by all three.

The tests' own model (`operation-rules.ts`) stays apart from it, so that each is held against the other.

## Plan

**Planned again, 2027-01-01,** against the release as built and `1119`'s branch, by reading. It moved to 0.119.0 that day, when 0.118.0 was cut to what it strictly needs, and is the first story there.

- **It is larger than L as written: three stories.** Steps 1 to 4 (L: seven files, about 16,900 lines), step 5 (M to L: the other thirty or so files, several of them in SQL) and step 6 (M: the question, on the command line, in the back office and for a change with no workspace). They are written up apart when it starts.
- **The first step, S and safe by itself:** `places/rows.ts` with a few named facts (takes away, moves, comes out of the bin, leaves this parent), a test that lists the files that read a kind today and fails for a new one, and the files of `packages/content` that already hold the rows converted, with nothing behaving otherwise. It stops the readers growing. It mends nothing by itself.
- **Also holding rules of place, and not named below:** `goes-with.ts`, `shared-places.ts`, `workspace-lost-places.ts`, `order-with-moved-in.ts`, `place-restored.ts`, `restore-of.ts`, `folders-binned.ts`, `inTheirPlaces` in `transfer/order.ts`, and four functions of `change-undo.ts`.
- **"`workspace_pending` is as it was"** means as `1272` left it, with `target_keys`.
- **The one-reader test** also names the two back-office files that read a kind through the API.

How sure: the design is firm, the list of answers is `1087`'s. The one that could change the work is its decision.

**In the code today**

- Six kinds of row, read by about 32 files in `data`, `content`, `server` and `cli`, among them the requests, copying to another workspace, twins, linked sites and `packages/cli/src/support/forms.ts` in SQL of its own.
- `placesIn` (`workspace-places.ts`) follows moves, bins and deletes. `nodePlaces` (`node-places.ts`) follows moves again by itself. `child-order.ts` has order. `planPending`, `goingBy` and `inOrder` each hold rules of the publish.

**What is changed, in order**

**Since `1150` to `1155`** (decided by the maintainer, 2026-12-30: the recycle bin is a list, not a place), the module has no place within the bin to work out: an item is in it, by itself or with what it was deleted with, and leaves only by a restore. A row that moved something within the bin, or out of it, in a workspace opened on 0.117.0 is still read.

1. `packages/data/src/places/`: `rows.ts`, the only reader of a row's kind, giving what a workspace did as named facts; `place.ts`, the place after an operation; `merge.ts`, `merge(before, mine, theirs)`. The last two are pure and read no database.
2. `placesIn`, `nodePlaces` and `child-order.ts` move there and become one reading. Their callers keep the functions they call.
3. `planPending`, `settlePlan` and the `binned` of `planFor` (`workspace-merge-run.ts`) ask `merge`. The words stay in `workspace-merge.ts`.
4. The apply loop, `moveTo` and `reorder` write the place they are given. `documents.ts` asks for its view, and for what `#recordPending` and `#removeInWorkspace` keep.
5. The other readers, a package at a time.
6. Asking, as decided in `1087`: *mine* or *theirs* for a place in `workspace conflicts` and `workspace resolve`, and in the back office as its board has it.

Steps 1 to 4 can land without 5. If the release is short, 5 becomes a story of its own and the list in the test names what is left.

**Tests.** `tests/places.test.ts` first: a case for each row, by the row's name. `tests/places-one-reader.test.ts`: files that may read a kind are `places/`, the schema and its migrations. Then the pairs, sequences and lived-in site, on both databases.

**What may break.** The publish's order of writing (`inOrder`), which is what lets a move out of a deleted branch work: move it as it is. Speed, as the view is read on every tree request: read a workspace's rows once for a request, as `placesIn` does. Rows are as they were, so an older server beside reads and writes the same.

**Shares** `workspace-merge-run.ts` and `documents.ts` with `1119`, `1121`, `1123` and `1141`: all go first. `1106` waits for it.

**Size:** L.

## Acceptance criteria

- [ ] A path typed into a command in a workspace finds an item the workspace moved at its new place, and not at its old one (`childrenCalled`, `namedPath`); `content show` and `media show` give the new path.
- [ ] The module gives, for pages, media and the Library, the place after each operation of `1087`'s first table, and `merge` gives a place or a question for each row of its second. A unit test holds each row by name.
- [ ] A workspace's view of the tree, its publish plan and what the publish writes ask the module. A test lists the files that may read the kind of a workspace's row, and fails for any other.
- [ ] The pairs and the kept sequences of `938` and `1049` pass unchanged on SQLite and Postgres, and a random run of twenty minutes on each finds nothing.
- [ ] The table `workspace_pending` is as it was and there is no migration. A workspace opened on 0.117.0 with a row of each kind publishes to the same end after the upgrade, shown on the lived-in site of `954`.
- [ ] A workspace that bins or deletes what another has moved since is asked one question, which says where the item went: “Offers was moved to Shop. Delete it anyway?” (provisional; decided by the maintainer 2027-01-01, row M8). Yes bins it from where it is now. No keeps it there, as Main has it, and the workspace's deletion goes. Somebody who may not open *Shop* reads “moved elsewhere”. For pages, media and Library items, by `crombolo workspace publish`, in the back office and by the MCP tool.
- [ ] A publish answers as it did before, but for what `1087` decided otherwise. Each such change is in the release notes.
- [ ] The large benchmark of `945` is no slower than `951` would notice.
- [ ] `workspace-merge-run.ts` and `documents.ts` are shorter than at 0.117.0, with the figures here.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
