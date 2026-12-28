# 992 — Publishing a workspace and the fields a person may not change

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 991

## Story

As someone who protects a field, I want to know who may put a change to it live, so that the docs and Crombolo agree.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

**Security, low.** `docs/permissions.md` says that a person may publish a workspace when they could make every change in it directly. Publishing asks areas, start folders, permissions and languages, and not fields with a permission of their own or shared fields (`mergeRefusals` in `packages/server/src/workspaces.ts`). Whoever saved the change was asked.

**Decided by the maintainer, 2026-12-28:** protected and shared fields are asked about as they are saved, as now, and not again at a publish. The docs are put right. Whoever publishes needs no right to the field; where a second person must agree to a value, a workflow is the way.

## Acceptance criteria

- [ ] `docs/permissions.md` says it at the rule and in the table of what a publish asks, and so does the guide on workspaces if it speaks of who may publish.
- [ ] A test holds it: somebody without the field’s permission publishes a workspace in which somebody with it changed the field, and is refused the same change made by themselves, for a protected field and a shared one.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
