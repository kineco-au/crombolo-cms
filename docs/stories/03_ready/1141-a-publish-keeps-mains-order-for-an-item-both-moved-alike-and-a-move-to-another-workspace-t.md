# 1141 — A publish keeps Main’s order for an item both moved alike, and a move to another workspace takes the moves into it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who publishes a workspace, I want what Main and the workspace agree on left as Main has it, and nothing dropped unsaid.

## Context

Found on 2026-12-30 by a review of what 0.117.0 changed. Not tried: read from the code. All three were so in 0.116.0, and lose no content.

1. A workspace moves Y into B; Main moves Y into B too and sorts it first. Publishing repeats the move, and `move` always gives the last place (`packages/data/src/repositories/documents.ts`), so Y ends last in B, unsaid. Story 1071 mended this for orders only.
2. A workspace makes page P and moves Main's page Z under it. *Move* P to another workspace: Z's move is dropped from the first and not taken to the second (`stillNamed` and `hasPagesBelow` in `packages/server/src/workspace-copy.ts` look at `parent_id` only). Z going back when P is deleted is on purpose (606); nothing says a *Move* should do it.
3. A workspace sorts the items below A, and Main bins one of them. The publish is refused, “is in the recycle bin in Main”, though the workspace changed nothing else of that item. Since 1071 an item Main moved away is left out of the order and the rest published. **A decision:** leave the binned item out of the order as well, or keep refusing.

## Acceptance criteria

- [ ] A test shows each first.
- [ ] An item the workspace and Main both moved to one place keeps the place among its siblings that Main gave it.
- [ ] Moving a made page to another workspace takes with it the moves of other items into it, or refuses and says which items are in the way.
- [ ] The third is decided by the maintainer before it is built, and built as decided.
- [ ] Each joins the pairs and sequences of `938`. No new `crombolo` command.
- [ ] Release notes.
