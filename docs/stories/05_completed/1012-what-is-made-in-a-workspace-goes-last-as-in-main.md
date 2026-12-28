# 1012 — What is made in a workspace goes last, as in Main

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want a page I make in a workspace to stand after the others, so that publishing doesn’t put it first in the menu.

## Context

Found by the pairs of operations of `938`, 2026-12-29, on SQLite and Postgres. Its pairs are on the waiting list in `tests/support/operation-pairs-waiting.ts` and come off it with the fix.

71 pairs. What is made, copied or moved in a workspace is given place 0, as only the workspace’s own items are counted (`packages/data/src/repositories/nodes.ts`, about 910), so it stands among the first and stays there once live.

## Acceptance criteria

- [x] A test shows each fault first, committed failing: `tests/workspace-made-last.test.ts`.
- [x] Made, copied or moved in a workspace, a page, media item, Library item or folder is last among all it stands beside there, and stays so once published. Media folders, that is: the Library’s folders are Main’s, and
  the Library lists by name.
- [x] An order chosen in the workspace is kept, one made there put among Main’s included.
- [x] Two workspaces that each add one publish in either order without moving what was there.
- [x] Its pairs are off the waiting list of `938`, and pass.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing test showed.** All 18 failed: what was made, copied or moved in a workspace came first there and in Main, at the top level too, as only the workspace’s own items were counted.

**In the workspace,** `nextPlace` (`packages/data/src/repositories/nodes.ts`) is the place after Main’s, the workspace’s own, and those it is to sort or move there. Creating, copying and moving all ask it.

**At the publish,** `placeMade` (`packages/data/src/child-order.ts`) puts what the workspace made after all that is there in Main by then, in the order it has. One stays where it is only if somebody put it before one of
Main’s, which the order they gave says. A sort in a workspace that names one it made is kept with all that is below the parent (`allPlaces`), or the publish could not tell a chosen place from an old one.

**One to be moved away** is left out of the order given where it was, unless it is named: the order was applied where it had gone. Found by `1011`; “one to be moved away takes no part in an order given where it was” showed it.

**Made before the upgrade,** in a workspace still open: it has place 0, or that of another. It shows there as it did and goes last at the publish. No migration, as nothing tells which places were chosen. What is
live already is left.

**One try changed.** `tests/support/workspace-content-tries.ts` made a page in Main after the workspace had made one beside it, and expected Main’s last. It now makes Main’s first.
