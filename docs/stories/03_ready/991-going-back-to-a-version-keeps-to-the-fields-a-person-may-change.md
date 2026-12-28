# 991 — Going back to a version keeps to the fields a person may change

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who protects a field, I want going back to an old version not to change it, so that the protection holds.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

**Security, medium.** `rollback` and `rollbackPlan` in `packages/content/src/operations.ts` ask for the permission, the languages and shared fields, and not for fields with a permission of their own, as every save does (`propertyRefusal`). Copying a change to another workspace asks only that the page may be changed: no language, protected or shared field
(`copyRights` in `packages/server/src/workspaces.ts`).

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Going back is refused where it would change a field the person may not, naming the fields, and the rest can be put back without them.
- [ ] A change copied or moved to another workspace asks what saving it there would.
- [ ] Fields that don’t differ are never in the way.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
