# 1020 — Member types can be changed where a change was reported served

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an administrator, I want to change member types on a site whose host reports what is live, so that they aren’t fixed for good.

## Context

Reported by people who host Crombolo, 2026-12-29, from a site on 0.116.0. The cause is confirmed in the code; the fault is not yet reproduced here.

Once a host has reported a change as served (`395`), every write of a type through the Management API without a workspace is refused, 409, *Build this in a workspace*. `isSchemaWrite` in `packages/server/src/served-schema.ts` names member types among them. No workspace holds a member type (`540`), and `906` settled that they are changed in Main, so nobody can make, change, copy, import, move or delete one there, administrators included.

**Moving a type in its tree is refused too,** for page, media, member and data types (`PutDataTypeByIdMove` and the same three). Reproduced by the same people on 0.116.0. `docs/workspaces.md`, “Which place takes what”, gives that move to Main, and to a workspace only on the *Components* screen.

The refusal says that types “go to the live site with a release here”, which supposes how the site publishes.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] With a change reported served, a member type is made, renamed, copied, imported, imported over, moved and deleted in Main, with `CROMBOLO_MAIN_WORKSPACE_ONLY` on and off. Where a workflow covers types, an administrator’s reason is still asked.
- [x] A type of any kind, or a data type, is moved in its tree in Main there.
- [x] Made, changed, copied, imported or deleted, a page, block or media type, a data type, a template, a component, a stylesheet and a script are still refused in Main there.
- [x] Everything else the rule matches is looked through: what no workspace can hold isn’t sent to one. `tests/every-change-has-a-place.test.ts` asks it of every operation, with a change reported served as well as without.
- [x] The refusal says *are changed in a workspace here: open one to change them*.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed** (`tests/every-change-has-a-place.test.ts`, now run with a change reported served as well). Ten operations had no place: each act on a member type, and moving a page, block, media, member or data type in its tree. Main refused them as schema, and `WORKSPACE_REFUSALS` refused them in every workspace.

**The rule asks what a workspace takes.** `isSchemaWrite` (`packages/server/src/served-schema.ts`) had its own list of what is schema, folders taken out by name. It now sends to a workspace only what is in `WORKSPACE_OPERATIONS`, the list a workspace itself is asked, less member types, which are in that list for reading and refused there. So what a workspace can’t take is Main’s without being named twice. Nothing else it matched was without a place.

**The site’s other rules still apply.** With a workflow over types, a member type’s change asks an administrator’s reason, and `CROMBOLO_MAIN_WORKSPACE_ONLY` doesn’t cover it, as `906` has them.

**The refusal** says that types, data types, templates, components, stylesheets and scripts *are changed in a workspace here: open one to change them*.

**Runs,** 2026-12-29: `tests/every-change-has-a-place.test.ts` and `tests/served-changes.test.ts`, on SQLite and Postgres.
