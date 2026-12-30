# 1146 — A site says where two items share a place in the order, and puts it right

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1133

## Story

As someone who runs a site, I want to be told where an earlier release left two items at one place, so that their order doesn't depend on chance.

## Context

Seen while `1133` was built, 2026-12-30. Until 0.117.0 an undo of a change of order, and a publish of an order given in a workspace, could leave two items below one parent with the same number. Which comes first then rests on how the database answers. Sites it happened to stay so until somebody sorts those items.

`checkTreeInvariants` (`packages/data/src/tree-invariants.ts`) calls it damage, `sort-order`, but `crombolo content check` says nothing of it: see the plan.

## Plan

**In the code today** (read, not run)

- `placed` in `packages/data/src/repositories/stored-damage.ts` runs `checkTreeInvariants`, which does find `sort-order`. `PLACES`, the words for each rule, has no row for it, so the finding is dropped.
- The check goes through a site in slices of ids, and a slice holds its own items and what each is in. Two that share a place and fall in two slices aren't seen even so.
- `loadTreeSnapshot` reads what workspaces made as well, whose numbers may be the same as Main's until a publish. The bin's top level is ordered by nothing people chose. Neither is damage.

**What is changed**

1. A check of its own in `stored-damage.ts` in place of the rule: the parents that hold two of one kind at one number, by a `group by` of parent, kind and number, Main's items alone, the bin's top level left out. For a workspace, `placesGiven` and `asPlaced` (`child-order.ts`, `1133`) say what its publish would leave.
2. A kind of damage, `same-place`, said of the parent with the items named, and `--repair order`. It numbers what is below that parent afresh, in the order shown now (by number, then by id), under the lock a sort takes and through the repository, so caches and other servers hear of it. In a workspace it is named and not repaired: sorting there puts it right.
3. `bun run generate`: `--repair` has a new answer.

**Tests, failing first,** on both databases: `tests/stored-damage.test.ts` (two in one slice, two in two slices, a workspace's item beside Main's, two in the bin, each of the three trees) and `tests/cli-content-damage.test.ts` (`--repair order`, with `--dry-run`, and run again).

**Upgrade:** none. An older server isn't troubled by the new numbers.

**Shares** `child-order.ts` with `1088`: before or after it, not beside it.

**Size:** S.

## Acceptance criteria

- [ ] A test makes such a site and shows that `crombolo content check` says nothing of it, or shows what it says and corrects this doc.
- [ ] `crombolo content check` names the parent and the items that share a place, for pages, media and the Library, in Main and in a workspace.
- [ ] In Main, `crombolo content check --repair order` gives each a place of its own, in the order they are shown in now, and says so.
- [ ] A sound site gets no such finding, one with items in the recycle bin or an order given in a workspace among them.
- [ ] No new `crombolo` command: `content check`, with `--repair`, does it. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] `docs/operations.md`, and release notes. SQLite and Postgres.
