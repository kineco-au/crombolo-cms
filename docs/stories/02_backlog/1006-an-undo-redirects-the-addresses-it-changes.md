# 1006 — An undo redirects the addresses it changes

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 945, 957

## Story

As someone who undoes a change, I want the addresses it takes away to lead to the pages, so that a link sent out meanwhile still works.

## Context

Found in the review of `945`, 2026-12-28, by reading. Not yet reproduced.

A page renamed or moved in Main redirects from its old address, and since `945` so does one renamed or moved by a workspace’s publish. Undoing either puts the page back at its first address and writes no redirect from the second, which answers *not found*. Nothing in `packages/server/src/change-undo.ts` asks the redirect tracker, nor does `crombolo site revert`.

**The other places that change an address are to be read too:** an import straight to Main, which brings the redirects its file holds and records none of its own, and a page restored to another place. And a workspace’s addresses are read just before its publish and not inside it, so a rename in Main at that moment could be missed.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] After an undo of a rename or a move, made in Main or by a workspace’s publish, both addresses reach the page, and those of the pages below it, in each language.
- [ ] `site revert`, an import straight to Main and a restore do the same, or are shown to already.
- [ ] Undone and done again any number of times, no address leads to itself or in a circle.
- [ ] A rename in Main during a workspace’s publish loses no address.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
