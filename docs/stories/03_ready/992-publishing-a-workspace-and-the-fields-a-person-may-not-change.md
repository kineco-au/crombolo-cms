# 992 — Publishing a workspace and the fields a person may not change

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 991

## Story

As someone who protects a field, I want to know who may put a change to it live, so that the docs and Crombolo agree.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

**Security, low.** `docs/permissions.md` says that a person may publish a workspace when they could make every change in it directly. Publishing asks areas, start folders, permissions and languages, and not fields with a permission of their own or shared fields (`mergeRefusals` in `packages/server/src/workspaces.ts`). Whoever saved the change was asked.

**Waits for the maintainer:** hold publishing to the rule as written, or say in the docs that fields are asked about as they are saved.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] As decided by the maintainer, with the docs saying the same.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
