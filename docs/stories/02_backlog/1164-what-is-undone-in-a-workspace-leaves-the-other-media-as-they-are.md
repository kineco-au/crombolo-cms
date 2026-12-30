# 1164 — What is undone in a workspace leaves the other media as they are

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1163

## Story

As an editor, I want undoing one item in a workspace to leave everything else as I put it, so that the publish does what the workspace shows.

## Context

Found 2026-12-31 by random sequences on SQLite while building `1148`, and there before it. Neither is traced.

- **Seed 416646576,** media: in one workspace, bin *Below*, bin *Deep* within it, undo *Below*. *Deep* comes out of the bin. The seed 652161740 of `1163` looks like the same fault.
- **Seed 416646505,** media: in one workspace, sort *Before*, undo *Item*. The published order is wrong. `1159` mended undoing the item that was sorted; here another one is undone.

## Plan

1. Try both on the code `1163` leaves. One that passes is kept as a sequence and closed here.
2. Trace what still fails, a test first, for media, pages and Library items. An item deleted by itself in the workspace stays deleted when what it is in is taken back.

## Acceptance criteria

- [ ] Both seeds' steps pass and are kept sequences.
- [ ] The same steps are tried for pages and Library items.
- [ ] No new `crombolo` command and no operation added.
- [ ] Release notes, if anything changed.
