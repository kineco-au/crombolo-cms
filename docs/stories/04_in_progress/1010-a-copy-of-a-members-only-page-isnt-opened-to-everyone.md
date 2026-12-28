# 1010 — A copy of a members-only page isn’t opened to everyone

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As a site owner, I want a copy of a members-only page kept to the same people, so that copying a branch never shows it to everybody.

## Context

Found by the pairs of operations of `938`, 2026-12-29, on SQLite and Postgres. Its pairs are on the waiting list in `tests/support/operation-pairs-waiting.ts` and come off it with the fix.

**Security, medium.** It takes somebody who may copy the page and publish the workspace, who isn’t told. 60 pairs.

Copying a page doesn’t copy who may see it (`copy` and `copyOne` in `packages/data/src/repositories/documents.ts`). In a workspace every page goes live with the publish, copies included, so a copy of a branch with a members-only page below it is shown to everyone, by the site and the Delivery API, and the publish asks nothing. In Main the copy is a draft, open to everyone once somebody publishes it.

**Decided by the maintainer, 2026-12-29:** a copy keeps the rule of what it was copied from. Publishing it asks nothing more, and opening it to more people is done on the copy, by somebody who may set public access.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A copy of a page with a rule of its own is never shown to more people than the page itself without somebody choosing that, in Main and in a workspace, alone and with those below it.
- [ ] The same for a page copied out from under a page whose rule it kept to, for media, and for a page made from a blueprint of one.
- [ ] Its pairs are off the waiting list of `938`, and pass.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
