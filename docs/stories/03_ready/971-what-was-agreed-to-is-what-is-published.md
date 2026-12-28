# 971 — What was agreed to is what is published

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 967

## Story

As an approver, I want my agreement to cover exactly what I saw, so that nothing changes under it.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- Part of a staged change can be dropped with no check that it is staged, nor of the person’s right to the item (`DELETE :key/pending/:id` in `packages/server/src/workspaces.ts`), and then be published under its own name with that part missing.
- An approver’s mark on a page stands after its times change (`coverageOf` in `workspace-requests.ts`).
- *Keep mine* names a field and not the value in Main it was chosen over (`rebaseWorkspacePage` in `packages/data/src/repositories/documents.ts`), so a newer value nobody saw can be overridden.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Dropping a pending change asks what undoing it on its page asks.
- [ ] A page whose times or place changed since is to be looked at again.
- [ ] An answer to a conflict given over a value that has since changed is asked again.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
