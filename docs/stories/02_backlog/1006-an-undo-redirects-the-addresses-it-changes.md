# 1006 — An undo redirects the addresses it changes

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.120.0
**Depends on:** 945, 957, 1119, 1120

## Story

As someone who undoes a change, I want the addresses it takes away to lead to the pages, so that a link sent out meanwhile still works.

## Context

**Moved to 0.120.0 by the maintainer, 2027-01-01.** The redirect an undo's own publish writes, from the address the undone change gave to the one that is back, is built with `1119`. What is left here is the other places named below.

Found in the review of `945`, 2026-12-28, by reading. Not yet reproduced.

A page renamed or moved in Main redirects from its old address, and since `945` so does one renamed or moved by a workspace’s publish. Undoing either puts the page back at its first address and writes no redirect from the second, which answers *not found*. Nothing in `packages/server/src/change-undo.ts` asks the redirect tracker, nor does `crombolo site revert`.

**The other places that change an address are to be read too:** an import straight to Main, which brings the redirects its file holds and records none of its own, and a page restored to another place. And a workspace’s addresses are read just before its publish and not inside it, so a rename in Main at that moment could be missed.

## Plan

**In the code today** (read and not run)

- A workspace's publish reads the addresses of what it moves or renames before it starts (`addressesBefore` in `node-operations.ts`), and writes the redirects after. After `1119` an undo is such a publish, so the main fault here goes with it. This story holds it by tests.
- `crombolo site revert` (`revertImport`) asks the tracker nothing.
- An import with content on the site is a publish too, after `1120`. Straight to Main is only a new site's first content, which has no address to lose.
- A page taken out of the bin to another place: it had no address in the bin, so nothing is written.
- `addressesBefore` runs outside the publish's locks. After `1119` it is another publish, not a rename in Main, that can come between.

**What is changed, in order**

1. `revertImport` captures the addresses of the pages its run touched, with those below them, notes them in the transaction (`keep`) and records the redirects once the files are back.
2. A page that comes out of the bin to another place redirects from where it was: the address of the page it was in, if that is live, with its own segment. One that goes back to its place needs none.
3. A publish asks inside its transaction whether Main changed since the addresses were read. If so it stops there, reads them again and runs again, as `publishing` does in `operations.ts`.

**Tests,** failing first, in `tests/undo-redirects.test.ts`: rename and move undone, with pages below and in two languages; undone and done again three times, with no address leading to itself; `site revert`; a restore to another place; two publishes of one page side by side, the second held at a stop point. Both databases.

**What may break.** Redirects are off on some sites (`trackRedirects`): nothing is written there. An address another page has taken since is that page's, as now.

**Goes after** `1119` and `1120`. `1099` moves the note `keep` writes, after this. Beside `1139` in `revert-import.ts`.

**Size:** M, not S, for the restore and the third.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] After an undo of a rename or a move, made in Main or by a workspace’s publish, both addresses reach the page, and those of the pages below it, in each language.
- [ ] `site revert`, an import straight to Main and a restore do the same, or are shown to already.
- [ ] Undone and done again any number of times, no address leads to itself or in a circle.
- [ ] A rename in Main during a workspace’s publish loses no address.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
