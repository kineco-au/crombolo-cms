# 994 — What Settings lets somebody read

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who looks after members’ details, I want only people with the Members area to see them, so that Settings doesn’t show them too.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

**Security, medium if not meant.** The search indexes screen gives anyone with Settings the names and stored fields of any page, media item or member, e-mail addresses included (`packages/server/src/adapters/search-index.ts`). Sensitive fields are never indexed. `docs/search.md` says that all of it needs Settings, and not that this reaches members.

**Settings also gives more than this.** An extension made in *Created* can name any page with those below it, media with their files, Library items, templates, scripts, workflows and user groups, and be downloaded by anyone with Settings (`packages/server/src/adapters/bundles.ts`, the `created/{id}/download` route). No area, start folder, Read or members-only rule is asked, and pages never
published are in it. `238` gives the tool to Settings on purpose. *What Settings reaches* in `docs/permissions.md` doesn’t say that it gives this.

**Decided by the maintainer, 2026-12-28:** Settings shows and packages only what the person could open anyway. Administrators do all of it.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] The search indexes screen gives a member only to somebody with Members, and a page, media item or Library item only to somebody who may open it, in its lists, counts and stored fields. Rebuilding an index needs Settings alone, as now.
- [ ] An extension with something in it the person may not open is not built or downloaded, and the answer says how many. Templates, styles, scripts and workflows in it need Code, and user groups need Users.
- [ ] Pages never published are in it only for somebody who may open drafts, and it says that they are drafts.
- [ ] The same from the back office, the management API and the command line. `docs/permissions.md`, *What Settings reaches*, says so. The release notes say which groups may need another area.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
