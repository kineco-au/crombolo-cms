# 1159 — Undoing a sort in a workspace puts every item back where it was

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an editor, I want undoing a sort in a workspace to leave the pages in the order they had before it, so that what I publish is in the order I see.

## Context

Found on 2026-12-30 by five minutes of random sequences on SQLite with all of 0.117.0 merged (seed 995638129; an older run found the same steps, seed 10867), on one site alone:

- `one workspace: sort Below`, `one workspace: undo Below`.

Undoing Below leaves the other pages the places the workspace gave them. Below and another page then seem to share a place, and the publish has the other first where Below was expected. No content is lost: the order is wrong. The cause was read, not proven. Not fixed in 0.117.0, by the maintainer's rule of 2026-12-30 that the random sequences stop no release.

## Plan

Not planned yet. The builder runs the seed first, finds the fewest steps and proves the cause. It is near `1141`, which changes how an order is published, and `1146`, which says where two items share a place: built after `1141`, and its fewest steps go on the waiting list of `938` until it is fixed.

## Acceptance criteria

- [ ] The seed's fewest steps are a kept sequence that fails first, on SQLite and Postgres.
- [ ] After a sort in a workspace is undone, every item below that parent has the place it had before the sort, in the workspace and once it is published, for pages, media and the Library.
- [ ] No two items below one parent share a place afterwards.
- [ ] The sequence is in the kept sequences of `938`, on one site and with the second site of `1049`. No new `crombolo` command: undoing in a workspace has one.
- [ ] Release notes.
