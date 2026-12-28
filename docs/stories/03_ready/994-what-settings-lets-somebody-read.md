# 994 — What Settings lets somebody read

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who looks after members’ details, I want only people with the Members area to see them, so that Settings doesn’t show them too.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

**Security, medium if not meant.** The search indexes screen gives anyone with Settings the names and stored fields of any page, media item or member, e-mail addresses included (`packages/server/src/adapters/search-index.ts`). Sensitive fields are never indexed. `docs/search.md` says that all of it needs Settings, and not that this reaches members.

**Waits for the maintainer:** ask for each result’s own area as well, or say so in `docs/permissions.md`.
**Settings also gives more than this.** An extension made in *Created* can name any page with those below it, media with their files, Library items, templates, scripts, workflows and user groups, and be downloaded by anyone with Settings (`packages/server/src/adapters/bundles.ts`, the `created/{id}/download` route). No area, start folder, Read or members-only rule is asked, and pages never
published are in it. `238` gives the tool to Settings on purpose. *What Settings reaches* in `docs/permissions.md` doesn’t say that it gives this.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] As decided by the maintainer, with the docs saying the same.
- [ ] The same decision holds for extensions made in *Created*, by the back office, the management API and the command line.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
