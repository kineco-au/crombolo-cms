# 1146 — A site says where two items share a place in the order, and puts it right

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1133

## Story

As someone who runs a site, I want to be told where an earlier release left two items at one place, so that their order doesn't depend on chance.

## Context

Seen while `1133` was built, 2026-12-30. Until 0.117.0 an undo of a change of order, and a publish of an order given in a workspace, could leave two items below one parent with the same number. Which comes first then rests on how the database answers. Sites it happened to stay so until somebody sorts those items.

`checkTreeInvariants` (`packages/data/src/tree-invariants.ts`) calls it damage, `sort-order`, but `crombolo content check` said nothing of the sites in `1133`'s tests. Why wasn't looked into.

## Acceptance criteria

- [ ] A test makes such a site and shows that `crombolo content check` says nothing of it, or shows what it says and corrects this doc.
- [ ] `crombolo content check` names the parent and the items that share a place, for pages, media and the Library, in Main and in a workspace.
- [ ] `crombolo content check --repair` gives each a place of its own, in the order they are shown in now, and says so.
- [ ] A sound site gets no such finding, one with items in the recycle bin or an order given in a workspace among them.
- [ ] No new `crombolo` command: `content check`, with `--repair`, does it. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] `docs/operations.md`, and release notes. SQLite and Postgres.
