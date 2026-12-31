# 1093 — Moving, ordering, binning and deleting are written once for all three trees

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1092, 1202

## Story

As a developer, I want one piece of code to move, order, bin, restore, delete and copy a page, a media item or a Library item, so that a fix reaches all three.

## Context

Part 2 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). `1092` lists what the three do differently and which differences are meant. This story makes the rest one.

Each kind keeps what is its own: a page its addresses and redirects, whether it is live, who may see it and its schedules; a media item its files, and their thirty days after a deletion; the Library its folders.

It can be built before or after `1088`. After it, the one set of operations asks the module of `1088` for an item's place, in one place and not three.

## Plan

How sure: the shape is, the size isn't, until `1092`'s table exists.

**In the code today**

- The three files hold `move`, `moveMany`, `sort`, `trash`, `trashMany`, `restore`, `deleteFromBin`, `emptyBin` and `copy`, or some of them, over one repository told its kind by `ofKind`. The Library goes through `ElementStore` (`packages/server/src/adapters/elements.ts`) and has a second set for folders.
- Three types of event (`DocumentEvent`, `MediaEvent`, `ElementEvent`) and three log functions.
- After `1119` most of these are reached in a workspace only, and what differs in Main (redirects, *Changes*, webhooks) is written by the publish, which is one code.

**What is changed, in order**

Since `1150` and `1151`, moving out of the bin isn’t one of these operations, and restoring makes a change for all three trees already.

1. `packages/content/src/tree-operations.ts`: `createTreeOperations(kind, own)`. `own` is what a kind does for itself, as few functions as `1092`'s table asks for: what is asked of the person, what is refused, what is done after (redirects, files), and the words.
2. The Library first, as the smallest, then media, then pages, each a commit that passes alone. The three files keep their exported operations and hand these on, so no handler or command changes.
3. One tree event, turned into the supported names and shapes where webhooks and extensions are told; one log function.
4. The accidents, each in a commit of its own with its test.

**Tests.** First, for each accident, a test that fails. `tests/tree-operations.test.ts` runs each operation for each kind through one table of cases. `tests/tree-operations-once.test.ts` is the rule over the source. The pairs, the sequences and the commands' tests, unchanged, on both databases.

**What may break.** The order of asking and writing: a refusal must still come before anything is written. A webhook's payload: hold each with its present test before step 3. The database is not touched, so an upgrade, open workspaces and several servers are not affected.

**Goes after** `1092` and `1119`. Better after `1088`, which leaves less to move. `1104` (0.119.0) waits for it.

**Size:** L until `1092` says; probably M after `1119`.

## Acceptance criteria

- [ ] Moving, ordering, binning, restoring, deleting, deleting from the bin, emptying the bin and copying are one set of operations that is told the kind. A test fails where `operations.ts`, `media-operations.ts` or `element-operations.ts` writes one of them itself.
- [ ] They raise one shape of event and write the log through one function. Each event that `1092` lists as supported keeps its name and shape: `bun run generate` changes nothing in the supported API.
- [ ] Each difference `1092` marked as an accident is gone, as it was decided. One that people can see is in the release notes.
- [ ] The pairs and the kept sequences of `938` and `1049` pass unchanged on SQLite and Postgres, and a random run of twenty minutes on each finds nothing.
- [ ] The commands that do these (`crombolo content`, `media`, `library` and `recycle-bin`) answer as before: their tests pass unchanged.
- [ ] The large benchmark of `945` is no slower than `951` would notice.
- [ ] The three files are shorter together than at 0.117.0, with the figures here.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
