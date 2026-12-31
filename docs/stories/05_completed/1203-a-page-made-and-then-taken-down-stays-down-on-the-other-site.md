# 1203 — A page made and then taken down stays down on the other site

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.1
**Depends on:** —

## Story

As somebody who runs two copies of a site, I want a page I took down on one to be down on the other however its changes are brought there, so that nothing I unpublished is made public.

## Context

Found 2026-12-31 by people who host Crombolo, upgrading to 0.117.0, by a test of theirs: the one behaviour of some 6,300 that changed. They say 0.116.0 left the page down. Here it was read in the code of `v0.117.0`, not run.

**What happens.**

1. On one site a workspace that makes a page is published, then a second that unpublishes it. The page is down there.
2. On another site, which never had the page, the first change is staged (`PUT changes?stage=true`), then the second `into` the workspace the first answered.
3. Neither staging has a conflict, anything skipped or an action. The workspace's merge preview says the page is published, with no finding. Published, the page is live.

Staged and published one after the other, the other site ends right: published, then down.

**Why, as read.** `liveOn` (`packages/server/src/change-transfer.ts:706`) decides what a change does to whether a page here is live. For the second change the page was live before and isn't after, so it is to come down; but it looks at whether the page is live *here*, and a page made in this same workspace isn't live yet: it is live once the workspace is published. So it answers that nothing is to be done. `stagePage` has `arrivesDown` for a page made in the workspace (`madeHere`, at 3975 and 4011), and it is reached only when `liveOn` gave a language to take down. The same line is in 0.116.0, so what changed is how a page made in a workspace is read back there: to be found, as it may hide more.

## Plan

1. The test, failing first, in `tests/staged-made-then-down.test.ts` with two sites: the steps above, for a document; then one language of several; then made, taken down and brought back (it ends live); and each staged one at a time as well, which passes today.
2. Find what differs from 0.116.0 in how `stateOf(now)` reads a page made in the workspace, and say here what it was.
3. Mend it where the decision is: a page made in this workspace that the change takes down arrives down, whole or for the languages it names, and the merge preview says so.
4. The sequences of the second site (`1049`) gain "made, then taken down, both staged into one workspace", so that a random run can meet it.

No command, setting or operation is added, and no migration.

## What differs from 0.116.0

Read in the code of both, not run on 0.116.0. How a page made in a workspace is read back is the same in both, and so is the check in `liveOn`. What differs is what the first site sends.

- **0.116.0:** `exportChange` read a page at a change's version, but said whether it was live *as it is now*. The change that made the page, fetched once the page was down, said it was not live, so it arrived down (793), and the second change had nothing to do. Fetched before the page was taken down, it would have arrived live there too.
- **0.117.0:** `4afadca83` (story 1076) made a change say what was live as it left it (`liveOf`, `standingAfter`). That is right, and the first change now always says the page goes live. The check in `liveOn` then matters.

## Implementation

- **`liveOn`** (`packages/server/src/change-transfer.ts`) is told how an item made in the workspace is to go live with it (`workspaceLiveness`), and decides by that whether the change takes it down, whole or by language.
- **`stagePage`** also unpublishes one that a change before this one brought back: it is published in the workspace by then, and `arrivesDown` alone left it live.
- **Library items** had the same fault, by the same line, and are mended with pages. One deleted rather than taken down was right already.
- **The second site's sequences** are left for a story of 0.118.0: the second site stages and publishes each change by itself, and compares the two sites after each.

## Acceptance criteria

- [x] A page made by one change and taken down by a later one, both staged into one workspace, is down once the workspace is published, and the merge preview says it will be. `tests/staged-made-then-down.test.ts`, “taken down” and “in two languages, taken down in both”, for a page and a Library item.
- [x] The same for one language of several: that language is down and the others live. “in two languages, taken down in one”.
- [x] A page made, taken down and brought back by three changes staged into one workspace is live. “taken down and brought back”; and taken down once more, it is down.
- [x] Each of these staged and published one at a time ends the same as staged together. Each case has “each staged and published in turn”.
- [x] What differs from 0.116.0 is found and written here, or it is said that it wasn't found and what was ruled out. Above.
- [x] The tests fail before the change and pass after, on SQLite and Postgres. Before, 8 of 20 failed on SQLite; they were not run on Postgres then. After, all 20 pass on both.
- [x] The release notes of 0.117.1 have it, with what somebody who staged two such changes on 0.117.0 should look for: a page live on the other site that is down on the first. Under `## Unreleased`.

**Left to another story.** The second site's sequences staging two changes into one workspace: the second site stages and publishes each change by itself and compares after each, so holding two back is more than this fix. It is a criterion of `1124`, in 0.118.0.
