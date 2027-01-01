# 1326 — A second site takes a deletion and its undo of a page that had a draft

**Epic:** K — Moving content · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1302, 1123

## Story

As someone who takes changes from one site to another, I want a deletion and its undo to arrive as they were made, so that I am not asked about a page nobody touched there.

## Context

Taken out of `1302`, where it was found 2027-01-01 on SQLite. On one site, a page or a Library item is live with a newer draft beside it. It is deleted for good, and the deletion is undone. A second site takes the deletion, and then the undo. It has a conflict, “was changed here since”, though nobody changed the item there.

Nothing is lost by it: the second site publishes nothing until somebody answers, and the first has all it had.

From 0.118.0 nobody can make a new draft beside what is live in Main. One that was there before the upgrade stays until `1123`, so this can still be met.

Two kept sequences show it, and wait for this story in `tests/support/operation-second-waiting.ts`: “carried: a page with a newer draft deleted, and that undone (1075)” and “carried: a deletion of one with a newer draft undone (1075)”.

## What to build

1. Find what differs first: what the undo sends as the item's state before it, and what the second site has once it took the deletion. The draft is the likely one. That is read in the code, and not shown.
2. What an undo sends to another site accounts for a draft that was beside what is live, so that the second site finds the item as the undo says it was.
3. A draft that somebody made on the second site is still a conflict.

## Acceptance criteria

- [ ] A second site that took a deletion takes its undo with no conflict, where the item had a draft beside what was live, for pages and Library items. (The two sequences above, off the waiting list.)
- [ ] An item that was changed on the second site is still a conflict, with a test.
- [ ] No new `crombolo` command and no operation added. Tested on SQLite and Postgres.
