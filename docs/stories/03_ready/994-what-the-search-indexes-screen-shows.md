# 994 — What the search indexes screen shows

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who looks after members’ details, I want only people with the Members area to see them, so that Settings doesn’t show them too.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

**Security, medium if not meant.** The search indexes screen gives anyone with Settings the names and stored fields of any page, media item or member, e-mail addresses included (`packages/server/src/adapters/search-index.ts`). Sensitive fields are never indexed. `docs/search.md` says that all of it needs Settings, and not that this reaches members.

**Waits for the maintainer:** ask for each result’s own area as well, or say so in `docs/permissions.md`.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] As decided by the maintainer, with the docs saying the same.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
