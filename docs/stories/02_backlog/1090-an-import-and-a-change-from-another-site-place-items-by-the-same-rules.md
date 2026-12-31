# 1090 — An import and a change from another site place items by the same rules

**Epic:** K — Moving content · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1078, 1079, 1080, 1081, 1082, 1088, 1119, 1120

## Story

As a developer who moves content between sites, I want an import and a carried change to put each item where a publish would, so that a site and its copy end the same.

## Context

Part 1 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). 30 stories of 0.117.0 are about an import or a change carried to another site, and many are an item in another place, order or state on the second site (`984`, `1040` to `1045`, `1075` to `1083`, `1085`).

This story changes who decides the place, not how many paths an import has: planning an import once is `1095`.

Read in the code of the 0.118.0 branch 2026-12-31, nothing run.

**Much of it is done.** Since `984` the check and the staging both ask `packages/transfer/src/places.ts` (`placeSide`, `orderSide`) and `order.ts` (`placedIn`, `reordered`, `inBundleOrder`).

**What still decides a place for itself:**

| Where | What |
|---|---|
| `packages/transfer/src/check.ts`, `threeWayPlan` | The parent of an item that is made, inline |
| `packages/transfer/src/import.ts`, `applyBundle` | The parent of a made item (`landedUnder`, `parentless`) and of a folder, where a restored item goes, `putInOrder` |
| `packages/server/src/change-transfer.ts`, `stageSite`, `stagePage` | `parentIn`, `goesInto`, `binnedAbove`, `ordersIn`, and the place where no plan was passed |
| The same file, for a carried change | `placeAmong`, `stageOrder`, `comingOut`, `inTheirOrder`, `goesHere`, `placeOn`, `wasElsewhere` |
| `packages/server/src/seed/compile.ts` | `underHere`, and the numbering |

**Corrected:** an earlier reading said that after `1119` and `1120` only a new site's first content is written straight to Main. An extension's own content is too, on a site that has content (`applyExtensionContent` in `server.ts`, `applyContent` in `bundle-admin.ts`). So `import.ts` still meets items that are there already, and its places matter until `1095`.

`1222` changes nothing here: a push becomes a staged change, and is placed by the code above.

Since `1150` nothing is placed within a bin. An item comes out of one only by a restore, or by a change or file that has it out; `1153` carries a restore to the other site.

## What it waits for

- **`1088`:** the module `packages/data/src/places/` and `docs/places.md` (`1087`). Every step but the first needs it.
- **`1078` to `1082`:** they rewrite `stageInto`, `placeOn` and `exportChange`, so the names in the table's fourth row will move.
- **`1119` and `1120`:** which imports are staged.
- **`1153`,** if it is built in the same release: it touches `placeOn`.

Steps 2 to 4 and 6 are firm. Step 5 waits for the reading in step 1.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Read again** `stageInto`, `stageOrder`, `placeAmong`, `comingOut` and `placeOn` once `1078` to `1082` are in, and the module once `1088` is, and correct the table above.
2. **The cases, failing first.** Add to `tests/places.test.ts` the rows of `1087`'s table that are about a file and a site: made under a parent that is there, in the bin, not there, or in the same file; moved here, in the file, or in both; put in order here, in the file, or in both; restored by the file.
3. **`places.ts` in `transfer` asks the module.** The file is one side, the site is the other, and what was last applied (`content_applied`) is what both came from. `placeSide` and `orderSide` keep their names and what they answer, so the check and the staging follow with no change of their own.
4. **One function says the parent of a made item,** pure, in its own file beside `places.ts`. `check.ts`, `stageSite`'s `parentIn` and `import.ts` (first pass, folders, restore) call it. It takes what was read, and has a table of cases.
5. **A carried change asks the module too.** In `stageOrder`, `placeAmong` and `comingOut` the change is one side and the taking site the other. What is decided leaves these functions; the reads, the writes and the words to the person stay in `change-transfer.ts`.
6. **`import.ts` writes the place it is given,** and `compile.ts` only reads a folder's files into an order.

**No decision is the maintainer's.** Where the module's answer differs from today's and `docs/places.md` doesn't have it as decided, the builder brings the case to the maintainer before changing it.

**What may break**

- A carried change that names what the other site lacks. The module answers a place; it knows nothing of what is missing. Tried by the second site's sequences.
- A workspace staged on the release before has its rows already, and is published by `1088`'s rules. Tried by a workspace staged with the old code in `tests/upgrade-from-release.test.ts`.
- Speed: a query for each item where there was one for all. The module is given rows and reads nothing. The load tests measure no import today, so the large site of `945` is imported by hand before and after, and the times are written here.

**Size:** M.

## Acceptance criteria

- [ ] The file-and-site rows are in `tests/places.test.ts`, and those the code gets wrong or can't be asked today fail first.
- [ ] Where an item goes is asked of the module of `1088` by an import written straight to Main, by one staged into a workspace, and by a change taken from another site. A test over the source fails where one of the three chooses a parent or an order itself.
- [ ] What each decides is a function of what was read, in a file of its own, with a table of cases and no site. No function of 150 lines or more arrives or grows.
- [ ] Behaviour is unchanged: `tests/imports-land-in-place.test.ts`, `tests/import-order.test.ts`, the others on `tests/support/import-ways.ts` and the tests of `1078` to `1082` pass unchanged, on SQLite and Postgres.
- [ ] The sequences with a second site (`1049`) pass unchanged on SQLite and Postgres, between the two as well, and a random run of twenty minutes on each finds nothing.
- [ ] What is sent between sites is as it was: the release before sends to and takes from this one, shown by the `beside` jobs.
- [ ] An import of the large site of `945` takes no longer than before, with both times here.
- [ ] `docs/places.md` says that an import and a carried change ask the module. The release notes say something only if a place changes.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
