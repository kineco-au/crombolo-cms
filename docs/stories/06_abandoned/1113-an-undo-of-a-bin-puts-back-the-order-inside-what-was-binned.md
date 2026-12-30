# 1113 — An undo of a bin puts back the order inside what was binned

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S
**Depends on:** 1119, 1124

## Story

As an editor, I want the pages inside one I bring back to be in the order I left them, so that an undo leaves the site as it was.

## Context

Found on 2026-12-30 by the random sequences (`938`), on one site alone, while `1075` to `1077` were built.

`pages`: `Main: bin Item`, `Main: sort Newer`, `Main: undo step 1`. The order inside Item isn't put back (seed 314187545). `1071` and `1084` mended the order of what an undo puts back beside its siblings; this is the order beneath it.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Until it is fixed the release notes of 0.117.0 say what is known.

## Plan

**Not needed since `1150`** (decided by the maintainer, 2026-12-30: the recycle bin is a list, not a place). Nothing can be put in order in the bin, so what is in a deleted item comes back in the order it had. `1150` and `1151` have that as a criterion, and `1155` keeps the sequence as a refusal. The plan below is left as it was.

**In the code today** (`packages/server/src/change-undo.ts`, read and not run)

- What is beneath a binned item keeps its order in the bin, and comes out with it. The undo writes no order there (`comesOut` gives a place only to what moved).
- The sequence found puts the pages in order *while they are in the bin*, which only Main allows today: `sort` in a workspace refuses it. So that order was made on purpose since the bin, and by the fourth criterion below it stands. The third and fourth don't contradict each other: an order made elsewhere changes nothing, one made there stands.
- After `1119` nothing can make an order in the bin. The step is refused, and the sequence passes by that.

**What is changed, in order**

1. `readUndo` looks for an order set beneath each item it brings or moves back, by a change since (`orders/<key>`), and says so among what isn't as it was (`left`, a new reason): *“Item”: what is in it was put in another order since, and stays so.* The same in `crombolo revert`.
2. An item made again by the undo of a deletion has its order from what the change kept, as now. A test holds it.
3. The rule the sequences go by says that such an order stands.

**Tests,** failing first: `tests/undo-order-beneath.test.ts`, for the undo of a bin, a deletion and a move, with an order made elsewhere, by a workspace published since, and in the bin on 0.117.0. The kept sequence with the steps `1124` gives it, for pages and media. The Library is listed by name and has no order: there it holds that nothing changes. Both databases.

**What may break.** Nothing recorded is changed. An order made by hand in the bin on 0.117.0 has no change to find, so it stands and isn't named.

**Goes after** `1119` and `1124`, before `1089`, which moves the same functions.

**Size:** S.

## Acceptance criteria

- [ ] A test shows each fault first.
- [ ] The sequence is kept in `tests/support/operation-sequences-kept.ts` and passes for pages, media and Library items, on SQLite and Postgres.
- [ ] An undo of a bin, of a deletion and of a move puts what was beneath the item in the order it had, whatever was sorted elsewhere since.
- [ ] Where something beneath it was sorted on purpose since the bin, in Main or by a workspace published since, that order stands, and the undo says so.
- [ ] No new `crombolo` command: it mends ones there are. No operation added to the pairs and sequences of `938`, but the sequences kept.
- [ ] Release notes.
