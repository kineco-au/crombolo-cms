# 1124 — The pairs and sequences of operations do their work in workspaces

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1119, 1120, 1126, 1148

## Story

As a developer, I want the tests that try operations one after another to work the way a site now does, so that the clear runs before the release try what people can do and nothing they can't.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. `1087` is built after `1119` and doesn't wait for this.

The pairs and sequences of `938`, with the second site of `1049`, do many of their operations straight in Main (`Main: bin About`, `Main: sort Newer`). After `1119` Main refuses them.

## Plan

**What is so today.** The pairs are tried in four places (`PLACES`, `tests/support/operation-pairs.ts`): in Main, in a workspace, and across the two both ways. The sequences have three (`SEQUENCE_PLACES`): *Main*, *one workspace*, *another*. The kept ones are words, as `Main: bin Below`: 158 lines name Main in `operation-sequences-kept.ts` and 46 in `operation-second-waiting.ts`.

1. **A step in Main becomes one published at once.** The player opens a workspace, does the operation there by the same request, and publishes it, as two people working apart would. The place is called *published*: `published: bin Below`. Kept sequences are rewritten by that one word, and the meant state of each operation in `operations.ts` stays, but for step 3.
2. **The places of the pairs** become: *in one workspace*; *published, then published*; *in a workspace, then published by another*; *published by another, then in a workspace*. The fourth is the case of Main changing under an open workspace, so nothing tried goes untried.
3. **What stays a step in Main:** deleting for good from the bin and emptying it (`1152`), and the Library's folders, as no workspace takes them. Restoring is a change with no workspace (`1151`), made and published by its own request, and any other step on something in the bin is refused (`1150`), so a kept sequence with one is a refusal or is dropped. `1155` leaves to this story the steps on the bin rewritten as publishes, and the counts before and after in `docs/testing.md`. *undo* is `changes/<id>/undo`, which makes a change with no workspace (`1119`), then published. *import* is staged, then published. Taking a page down or bringing one back from Main, and an import that names no workspace, are made and published as a change with no workspace (`1148`), by its own requests.
4. **What can't happen any more,** and is dropped: a draft saved in Main and left; an item made in Main and never published, which now comes only from another site or an old file and is tried in the carried pairs; a page's times (`1122`). `NOT_RECORDED` for media by hand goes too, as each is now a change that can be undone, and those pairs are tried.
5. **The generator** (`sequenceOf`, `mixedSteps`) draws from the new places. The same seed then does other steps, so `operation-seeds.test.ts` and the seeds named in stories are of before.
6. **Files:** `operation-pairs-*-main` are renamed `-published`; `operation-type-pairs.ts` has the same four places.
7. **Five kept sequences** are shown failing by taking their fixes out one at a time, and named here.

**Tests:** these are tests. A rule broken on purpose is still found (`operation-rules.test.ts`). Both databases.

**What may break.** Time: a publish for each step in place of a request. Measure the pairs before and after; if CI is longer by more than a quarter, the pairs that differ only by who publishes are left to the night, said in `docs/testing.md`.

**Order and size.** L, not M. With `1119`, which it must be merged with: Main refuses the old steps from that commit on. `1148` adds its own operations as it lands: here they take the new places. The ten-minute runs and `1100` after it. `949` reads its places.

**For 0.118.0** it keeps all of this. `1123` is for 0.119.0, so what waited for it is changed: the ten-minute runs and `1100` come after this story, and the option by which a test's server writes to Main goes with `1123`, whose tests are then the last to use it.

## Acceptance criteria

- [x] Each operation that was done in Main is done in a workspace that is then published, by the same commands and requests a person would use.
- [x] What a person does in one step is done as a change with no workspace (`1148`), and is tried against a workspace that changes the same thing, both ways round and with the second site.
- [x] Two workspaces that change the same thing and are published one after the other take the place of Main and a workspace changing it, so that nothing that was tried goes untried. The story says what, if anything, can no longer happen and is dropped.
- [x] Each kept sequence in `tests/support/operation-sequences-kept.ts` is rewritten the same way and still fails without its fix, shown for five of them, or is dropped with why.
- [x] The number of pairs and of sequences tried is said before and after, in `docs/testing.md`.
- [x] A random run of ten minutes on SQLite and five on Postgres, with the second site, finds nothing or each thing found is in a story.
- [x] The nightly run (`1033`) and `1100` use these, with no sequence of the old places left.
- [x] No new `crombolo` command and no operation added: it moves those there are.
- [x] No test of this story's is left that has a server write to Main: `aboutMain('1124')` and `writesMain: '1124'` are used nowhere, the rows of `docs/testing.md` under this number are gone, and the number in `tests/main-writes.test.ts` falls with them.

## Implementation

**The places.** `PLACES` (`tests/support/operation-pairs.ts`) has the four of the plan, and a step is worded `published: bin Item`. What is published at once goes by the requests a person makes: most in a workspace that is then published (`publishedAtOnce`), the rest as a change with no workspace (`publishedForPage`, a restore, an undo, an import). Two things are still done in Main itself, as no workspace takes them: deleting for good from the recycle bin, and the Library's folders.

**How many, and how long.** The numbers before and since are in `docs/testing.md`. The pairs of pages, media and the Library took 380 seconds of test time on SQLite, and 343 before: a tenth more, so none is left to the night.

**What can no longer happen, and is dropped**

- A draft saved in Main and left there, and an item made in Main and never published. 16 kept sequences began so and are gone. Those that only used a draft to have something changed are kept, with the change published.
- Media moved or put in order by hand, recorded in no change. Each is a change now, so its undo is tried: 107 more pairs.
- What waited for `1145` and `1326`, and the pages' part of `1081`, needed a draft in Main. They are off the list of what waits. The stories stay open, as a site that was upgraded may still hold such a draft until `1123`.

A site that an earlier release left with drafts is still tried, in `tests/change-same-live.test.ts`, by `twoCopies(…, { drafts: true })` under `1123`.

**What other tests expected, and why it changed.** No product code was changed.

| Test | What it expects now | The rule |
|---|---|---|
| `workspace-keeps-its-text` (8 cases) | A workspace takes an item down, Main publishes a change to it, and the workspace brings it back: the workspace has its own text, and what is live stays Main's | `1051`: where only Main changed the text, the publish is right to leave Main's. Before, Main's text was a draft, so nothing of it could be live. A text the workspace did change is still asked about, in the same test |
| `undo-in-the-bin` (1) | The undo says that the page isn't live again, as it is in the recycle bin | Decided 2027-01-01: the change was live, its undo puts the text back, and the page stays down |
| `imports-beside-a-workspace` (2) | An import into what only a workspace has says that the place isn't here | `1052` and `1119`: an import waits in a workspace of its own, which doesn't have it |
| `kept-at-the-top`, `workspace-nothing-lost` (4) | As before | What Main has in its bin is deleted there by the bin's own request |

**Found by the random runs, 2027-01-01.** Ten minutes on SQLite (1,382 sequences) and five on Postgres (97), with the second site. One fault was new: media stand in another order on the other site after an undo. It waits for `1079`, where it is written down, and the random runs know it by where it comes.

**Five fixes, each taken out by itself,** and the kept sequences that fail without it:

| Fix | What fails |
|---|---|
| `1051`, a workspace has its own text where it took the item down | “down, taken down there, changed in Main, then set to go live” and two like it, of a page and a Library item |
| `1150`, what is in the recycle bin is changed only by what may change it | “binned with what it is in, moved out, then the first undone” and nine more |
| `1159`, undoing one of a sort puts each item back where it was | “put in order in a workspace, and one of them undone”, the same carried, “and another beside it undone” (pages and media), and “put in order and binned, and another undone” |
| `1247`, a move into what Main has since binned counts for nothing | “deleted in a workspace, what it was moved into deleted in Main”, “made and deleted in Main with what it was in, then deleted in a workspace”, and “put in order in what was moved to what Main bins” (pages and media) |
| `1265`, a copy takes what is below an item where the workspace has it | “copied in a workspace that moved it, once Main has binned it” and “copied in what a workspace moved, once Main has binned that” |

**Both fixes of `1141`** pass every kept sequence when taken out, as they did before this story for the first of them. They are held by `workspace-same-move.test.ts`: without the first, five of its tests fail; without the second, the two written here, “binned with what they are in, none is put in order there, nor said to be”.

**Four more that no kept sequence notices** when taken out: `1055`, `956` and `957` together, `1048`, and `1279`. Each is held by its own tests, which fail without it: `workspace-brought-back-in-both.test.ts` (3), `undo-one-after-another.test.ts` (5), `change-transfer.test.ts` (8), and `put-back-in-main.test.ts` with `change-deletions-carried.test.ts` (5).

**Run on both databases, 2027-01-01:** the 75 test files that changed or that try operations. 5,376 pass and one fails on each: `undo-in-the-bin` still expected the undo to say nothing. Mended as above, it passes on both.
