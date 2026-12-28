# 1012 — What is made in a workspace goes last, as in Main

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want a page I make in a workspace to stand after the others, so that publishing doesn’t put it first in the menu.

## Context

Found by the pairs of operations of `938`, 2026-12-29, on SQLite and Postgres. Its pairs are on the waiting list in `tests/support/operation-pairs-waiting.ts` and come off it with the fix.

71 pairs. What is made, copied or moved in a workspace is given place 0, as only the workspace’s own items are counted (`packages/data/src/repositories/nodes.ts`, about 910), so it stands among the first and stays there once live.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Made, copied or moved in a workspace, a page, media item, Library item or folder is last among all it stands beside there, and stays so once published.
- [ ] An order chosen in the workspace is kept.
- [ ] Two workspaces that each add one publish in either order without moving what was there.
- [ ] Its pairs are off the waiting list of `938`, and pass.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
