# 1159 — Undoing a sort in a workspace puts every item back where it was

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an editor, I want undoing a sort in a workspace to leave the pages in the order they had before it, so that what I publish is in the order I expect.

## Context

Found on 2026-12-30 by five minutes of random sequences on SQLite with all of 0.117.0 merged (seed 995638129; an older run found the same steps, seed 10867), on one site alone:

- `one workspace: sort Below`, `one workspace: undo Below`.

The publish has Newer first where Below was expected. No content is lost: the order is wrong. Not fixed in 0.117.0, by the maintainer's rule of 2026-12-30 that the random sequences stop no release.

## Plan

**In the code of 0.117.0** (read, and it gives the very order the seed reports; not run)

- A sort in a workspace writes one `sort` row in `workspace_pending` for every item of Main's below the parent, so each is listed as *Put in another order*, though one was dragged.
- Undoing one item (`undoPage` in `packages/server/src/workspaces.ts`, and `dropPart` for a single waiting row) drops that item's row alone. It has Main's number again; the rest keep the workspace's.
- With the seed: Main has Below 0, Newer 1, Never 2, Down 3, Members 4. Sorted, Newer 0, Never 1, Down 2, Members 3, Below 4. Undone, Below is 0 and so is Newer.
- At the publish, `givingWay` (`1133`, the end of `apply` in `packages/content/src/workspace-merge-run.ts`) takes Below for something Main put at that place since, and puts it after Newer.
- *Move* to another workspace undoes the item in the first by the same `undoPage`, and a copy drops the row the other workspace had (`workspace-copy.ts`). Both can leave a tie.
- Letting the item put back go first in a tie isn't enough. Dragged from last to first and undone, it has the last number, as another has, and would end last but one.

**Decided by the maintainer, 2026-12-30:** undoing one item puts that item back in its place in Main, and the rest keep the workspace's order around it. Main has Home, About, News, Contact; a workspace drags Home to the end, then News to the front; undoing Home gives Home, News, About, Contact. Not chosen: undoing the whole order below the parent, which loses the other drags, and the order as one entry of its own in the list of changes.

**What is changed**

1. One function in `child-order.ts`, called in the transaction of `undoPage`, `dropPart` and the copy, once the item's row is dropped. It takes the items as the workspace places them (`asPlaced`), without this one, and puts it where as many of Main's items come before it as do in Main.
2. Where Main's items are then in Main's order, all the `sort` rows below that parent go, so undoing the one item dragged leaves nothing listed. Else the others' rows are numbered around the number the item has in Main. Where what the workspace made leaves no room before it, the item keeps a row of its own.
3. An item with no `sort` row is left as it is: undoing its text touches no order.
4. The publish isn't changed: no tie reaches it from here. A tie in a workspace open at the upgrade is published as today.

**Tests, failing first,** on both databases, in a new `tests/workspace-undo-a-sort.test.ts`: dragged from first to last, from last to first, and into the middle; two dragged and one undone; with one the workspace made among them, one it moved in, and one Main made since; by the item, by its waiting row, and by a move to another workspace. The rule in `undoneThere` (`tests/support/operation-pairs.ts`) compares numbers, and is to say the place among the others.

**Goes before** `1088`, which moves these rules into one module. It shares `child-order.ts` with `1146`: not beside it. `1141` changes how an order is published, not this; either may go first. No migration.

**Size:** S.

## Acceptance criteria

- [ ] The seed's fewest steps are a kept sequence that fails first, on SQLite and Postgres.
- [ ] After one item was dragged in a workspace and that is undone, every item below that parent has the place it had before, once it is published, for pages and media. The Library is listed by name.
- [ ] Where more were put in order, undoing one puts it where Main has it among them and leaves the rest in the workspace's order, and `docs/workspaces.md` says so.
- [ ] No two items below one parent share a place afterwards.
- [ ] The sequence is in the kept sequences of `938`, on one site and with the second site of `1049`. No new `crombolo` command: undoing in a workspace has one.
- [ ] Release notes.
