# 1185 — Putting an item into a workspace, and taking it out, are written once

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1088, 1195

## Story

As a maintainer, I want one piece of code to put an item into a workspace and one to take it out, so that copy, a pick, staging again and reopening can't leave it half there.

## Context

Item 14 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). Copy, a pick in a release, staging again and reopening each write an item's state into a workspace by hand. Faults: `926`, `958`, `970`, `1021`, `1039`, `1056`, `1072`.

**Read in the code 2026-12-31, nothing run. The premise holds.** `1159` wrote the first part, and the small pieces are there in `WorkspaceRepository`: `dropPage`, `takeOut`, `dropPending`, `settled`, and `keepFromBin` in `workspace-lost-places.ts`. What isn't written once is which of them go together.

An item's state in a workspace is: its version and values; its row and those of its languages (`workspace_document`, `workspace_document_culture`), with who may see it and the bases it was settled on; the rows that wait (`workspace_pending`: a move, the bin, a deletion, an order); the limits on a media item; and what was marked as settled.

**Taking out:**

| Caller | Its page | What waits | Out of the bin's list | Settled marks |
|---|---|---|---|---|
| Undone whole (`undoPage`, `workspaces.ts`) | Yes | Yes | Yes | Yes |
| One part undone (`dropPart`) | – | Yes | Yes | – |
| Copy (`workspace-copy.ts`) | Yes | Yes | Yes, at the end | By its route |
| A pick in a release (`giveValue`) | One or the other | One or the other | With the second | No |
| Staging again, a page put back (`staging-again.ts`) | Yes | **No** | **No** | **No** |
| Staging again, a move or an order | – | Some kinds | **No** | – |
| A change taken in (`change-transfer.ts`) | – | The bin alone | **No** | – |
| A linked site (`linked-workspaces.ts`) | – | Yes | Yes | – |

The last two aren't in the story, and are the fifth and the sixth. Whether each **No** is a fault or can't happen isn't known from reading: step 1 finds out.

**Putting in** is written by copy, a pick, staging again, a change taken in, and reopening (`change-undo.ts`). Each sets by itself whether the item will be live, who may see it, its place and the bin.

## What it waits for

- `1088` has the module for the rows that wait, and `1195` takes the decisions out of `staging-again.ts`.
- `1176` writes *will it be live* in one way, and `1175` does away with `giveValue`, if a pick becomes the release's. **Neither is among the dependencies above, and both should be:** before them, two of the five writers would be moved and then deleted or moved again.

Step 1 is firm.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

It has no choice for the maintainer: nothing people see is meant to change.

1. **The table as a test,** `tests/in-and-out-of-a-workspace.test.ts`: an item changed, made, moved, binned, deleted, put in order, with an access rule and with two languages; put in and taken out by each caller. After each, the workspace's rows are the same as by hand. A **No** that matters fails.
2. **Mend those,** each with its test.
3. **`takeOut(workspace, item, what)`** in `packages/data/src/places/item.ts`, over the pieces above: the whole item, or one part of it. In one transaction, with the ones beside it put back in order (`putBackInOrder`).
4. **`putIn(workspace, item, state)`** there. What to write is a pure function, `rowsFor(state, now)`, with a table. `state` says each part of the list above, so leaving one out doesn't build.
5. **The callers move over,** a commit each: copy, reopening, staging again, a linked site, a change taken in.
6. **A test over the source:** nothing else writes those rows, but for the editing of an item itself in `documents.ts`, media and the Library, which are listed.

**What may break.** Order: staging again takes all out before it puts any in, as two items can change places. `putIn` does one item, and the caller keeps the order. Speed: a large change taken in writes in batches, so `rowsFor` gives rows and the caller may write many together.

## Acceptance criteria

- [ ] Copy, staging again, reopening, a linked site and a change taken in put an item in and take it out through two functions, and a test fails where another writes those rows.
- [ ] After each, the workspace holds the same for the item as if it had been changed there by hand: one table of cases, on SQLite and Postgres.
- [ ] The faults listed above each have a case, and so has each **No** in the table: mended, or shown not to happen.
- [ ] What pins today passes unchanged: `workspace-copy*`, `workspace-undo*`, `site-staging*`, `import-again*`, `change-undo*`.
- [ ] A large import is no slower: the load test's number is here, before and after.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases, and a random run of twenty minutes on each finds nothing.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences. No migration.
- [ ] No function of 150 lines arrives or grows.
- [ ] Release notes, with what a mended fault did.

**Design.** None.

**Size:** M, right, once `1175` and `1176` are in. L before them.
