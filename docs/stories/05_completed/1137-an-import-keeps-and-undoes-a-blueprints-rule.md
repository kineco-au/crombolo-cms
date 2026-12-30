# 1137 — An import keeps and undoes a blueprint’s rule

**Epic:** K — Moving content · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 1010, 1019

## Story

As someone who imports into a site, I want an import to treat a blueprint's rule as it treats a page's, so that its undo leaves nothing behind and it drops nobody.

## Context

A review on 2026-12-30 read it from the code. Since `1010` a site file carries the rule a blueprint keeps for the pages made from it. The import took it, but noted it only for pages.

1. A blueprint here is for one group. Import a file whose copy of it is for two.
2. `crombolo site revert <run>`.

The blueprint kept the import's rule, and so did each page made from it later. A file without usernames also dropped the members the blueprint named here, which `1019` stops for pages.

## Acceptance criteria

- [x] A test shows each fault first, committed failing (`tests/import-leaves-the-rest.test.ts`).
- [x] Undoing an import puts back the rule each blueprint had.
- [x] Usernames a file leaves out stay as they are on a blueprint.
- [x] An undo that would put back a rule whose sign-in page is deleted is refused, and says so. One that takes away a blueprint with the sign-in page it came with goes through.
- [x] The same for an import into a workspace, once published.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **`packages/transfer/src/import.ts`** reads and notes a blueprint's rule as a page's, and `revert.ts` weighs it with the pages it names.
- **Into a workspace,** the tests showed another fault: a blueprint with a rule here was compared as if it had none, so the import was held by a conflict, whatever was answered. `pageNow` (`packages/server/src/change-transfer.ts`) reads it now.

No operation is added, so nothing joins the pairs and sequences of `938`: an import and its undo are in them, and blueprints are not.
