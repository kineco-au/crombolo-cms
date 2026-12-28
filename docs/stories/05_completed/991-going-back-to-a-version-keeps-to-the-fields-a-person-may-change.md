# 991 — Going back to a version keeps to the fields a person may change

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who protects a field, I want going back to an old version not to change it, so that the protection holds.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Reproduced (see Implementation).

**Security, medium.** `rollback` and `rollbackPlan` in `packages/content/src/operations.ts` ask for the permission, the languages and shared fields, and not for fields with a permission of their own, as every save does (`propertyRefusal`). Copying a change to another workspace asks only that the page may be changed: no language, protected or shared field
(`copyRights` in `packages/server/src/workspaces.ts`).

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Going back is refused where it would change a field the person may not, naming the fields, and the rest can be put back without them.
- [x] A change copied or moved to another workspace asks what saving it there would.
- [x] Fields that don’t differ are never in the way.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **Shown first** by `tests/protected-fields-restored.test.ts`: a protected field was put back, or emptied, by restoring a version. A copy to another workspace wrote a protected field, a language and a shared field its person may
  not change, replaced another's value of one, made a page with one, and took a page to the recycle bin without *Delete*. Taking one down without *Unpublish* was found while building; its test came with the fix.
- **A version put back** (`restoreRefusal` in `packages/content/src/operations.ts`): the values it replaces and those it leaves, in its scope (`rollbackValues`), are compared as a save's are. All the fields in the
  way are named, so the rest can be chosen at once.
- **A change copied** (`copyRefusal` in `packages/server/src/workspaces.ts`): `changing` in `workspace-copy.ts` says what the copy would write there and what it would do, and it is compared with the item as that workspace has it. The
  copy writes from the same helper, so what is asked is what is written. What comes along is asked the same.
- **A page the first workspace made** is asked as making it is, so shared fields aren't asked, as for a new page.
- **No migration and no new command.** `docs/permissions.md`, "Going back to a version, and copying a change".
