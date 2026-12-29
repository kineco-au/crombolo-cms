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

- [x] A test shows each fault first, committed failing.
- [x] A copy of a page with a rule of its own is never shown to more people than the page itself without somebody choosing that, in Main and in a workspace, alone and with those below it.
- [x] The same for a page copied out from under a page whose rule it kept to, for media, and for a page made from a blueprint of one.
- [x] Its pairs are off the waiting list of `938`, and pass.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**The faults, shown first** (`tests/copies-keep-their-rule.test.ts`): in Main and in a workspace, a copy of a members-only page, of one below the page copied, and of one that kept to the rule of a page
above it was for everyone once live. So was one copied from the recycle bin, one copied on to another workspace, and a page made from a blueprint of one. A media item copied through the repository lost its rule.

- **One place decides** (`packages/data/src/repositories/rule-of-copy.ts`), as an item is made: `copyOf` on what `DocumentRepository.create` is given. The rules it follows are in `docs/permissions.md`, "Who may see a copy".
- **In a workspace** the rule it was copied with is kept beside the one it has (`base_access`), so the publish, and copying it to another workspace, ask *Public access* only where somebody changed it since.
- **A blueprint** holds its page's rule in `public_access`, on its own node. The back office names the blueprint in `Crombolo-Blueprint` when it makes the page (`packages/backoffice-host/plugin/blueprint-of-page.js`), as Umbraco's client leaves it out.
  A page whose blueprint is gone by then is refused, as nothing says who it is for.
- **A site file** carries a blueprint's rule as it does a page's.

Its 60 pairs are off the waiting list and pass; none showed another fault. No migration, no new command.
