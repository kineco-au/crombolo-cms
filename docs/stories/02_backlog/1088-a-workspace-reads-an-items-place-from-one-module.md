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

**An item deleted for good that a workspace changed (row M6),** to be settled when it is built. Decided by the maintainer, 2027-01-01: the publish offers both answers. What follows was read in the code on that day, and not run.

- **The workspace's edits are gone by then, which comes first.** `deleteNodeRows` (`documents.ts`) deletes every version and value of the item, the workspaces' with Main's, and its rows in `workspace_document` and `workspace_pending`. What is left is one row of the kind `gone`, with the name. So *mine* has nothing to put on top until the deletion keeps what each open workspace had: its text, its names, whether it was to be live, and where it had moved it. Where that is kept is to be chosen. In the change that deletes it there is no migration, but a deletion in no change has nowhere. A column or table beside the `gone` row needs a migration, which the criterion below rules out as it stands. An item deleted before the upgrade, or by an older server beside this one, has only *theirs*.
- **What comes back with it.** *Mine* can be built on the undo of the deletion: `undoInWorkspace` makes an item again from what the change kept, under its own key, in a workspace, and the edits are saved over it. But `readUndo` takes a whole change, and this is one item of it, so it has to be told which.
  - **The links hold.** A link or a picker on another page is stored in that page's value, by the item's key, and deleting the item doesn't touch it. It leads nowhere while the item is gone, and leads to it again once it is made under its key and live. One that somebody took off the other page meanwhile stays off.
  - **Not back:** the comments, open ones too (`deleteNodeRows` deletes the threads), who had asked to be told of it, scheduled times, and the earlier versions of a page or Library item. Media's versions are kept by the change, but an undo in a workspace leaves them out. `1156` brings back versions and closed comments.
- **Deleted from the recycle bin.** It is kept all the same, in the change that binned it, or for media binned by hand in one of its own (`keepBelowInBin`). Where no change binned it, nothing is kept. *Mine* then makes only what was kept of the workspace's. Nobody knows its rule or hostnames, so it is made as a draft. Under the same key, so links hold there too.
- **Where it goes.** Where the workspace had moved it, if it had; else where Main had it. If that is gone for good the undo today puts it at the top level. *Mine* asks for a place instead, as a restore does, and so too where it is in the recycle bin.
- **What was below it.** The change keeps each as an item of its own, and its undo brings all of them. Recommended: *mine* brings the item, and below it only what the workspace changed, with what those are in, and says how many stay deleted. All of it is what undoing the deletion is for. What the workspace made below it is still there, marked as having lost its place, and goes back under it.
- **Who may open it.** The change keeps its own rule and the nearest above it (`limits`), and `limitsBack` decides as for an undo: its rule is put back, and where the rule above now lets in more people the page is a draft, and a file is closed to visitors. Nothing known of its rule is taken as the same. A rule that the workspace had set itself has to be kept with its edits, and is used only where it opens the item to nobody the other didn't. It asks for the right to make an item of that kind where it goes, and to publish it where it is to be live. Somebody without it is offered *theirs* alone.
- **A type that went too:** *mine* is refused, naming the type. Today's undo leaves out and names an item like this only where it goes back into the recycle bin (`withoutTypeless`). What it says of any other is to be tried first.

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
- [ ] A workspace that moved or changed what another has deleted for good since is asked, with both answers (decided by the maintainer 2027-01-01, row M6). *Theirs*: it stays deleted and the work here is not published. *Mine*: the item is made again under its key, with the workspace's edits, and a link to it from another page leads to it again. For pages, media and Library items, deleted straight and from the recycle bin.
- [ ] An item made again that way is open to nobody it was closed to, needs the right to make one there, asks for a place where what it was in is gone or in the recycle bin, is refused by name where its type is gone, and says what doesn't come back with it.
- [ ] A publish answers as it did before, but for what `1087` decided otherwise. Each such change is in the release notes.
- [ ] The large benchmark of `945` is no slower than `951` would notice.
- [ ] `workspace-merge-run.ts` and `documents.ts` are shorter than at 0.117.0, with the figures here.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
