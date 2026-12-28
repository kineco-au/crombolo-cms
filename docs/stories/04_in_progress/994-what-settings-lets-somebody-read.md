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

- [x] A test shows each fault first, committed failing.
- [x] The search indexes screen gives a member only to somebody with Members, and a page, media item or Library item only to somebody who may open it, in its lists, counts and stored fields. Rebuilding an index needs Settings alone, as now.
- [x] An extension with something in it the person may not open is not built or downloaded, and the answer says how many. Templates, styles, scripts and workflows in it need Code, and user groups need Users.
- [x] Pages never published are in it only for somebody who may open drafts, and it says that they are drafts.
- [x] The same from the back office, the management API and the command line. `docs/permissions.md`, *What Settings reaches*, says so. The release notes say which groups may need another area.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **Shown first.** `tests/settings-shows-what-they-may-open.test.ts` signs in as somebody with Settings alone, somebody with a start folder elsewhere, somebody without Read and somebody with every content area but not *Code*, *Users* or
  *Members*. All of them found a member and every page by searching an index, read their stored fields, and downloaded an extension holding what they may not open.
- **One rule.** `readableNodes` in `packages/server/src/openable.ts` is `openableNodes` with the Read of media and the Library, which are held for a whole tree. An administrator, and somebody who reads everything, isn't looked through.
- **Search indexes.** For anybody else, every match is read by key, best first, and the ones they may open are paged and counted (`SearchIndex.matchingKeys`, `everyKey`). Stored fields of anything else answer as an item that isn't there. A count is of what the
  index holds that they may open (`search-index-reach.ts`), and the health is the index's own, so an index doesn't look empty to somebody who may open none of it. `crombolo index list` of another site counts the same way.
- **Limits.** From a service outside the database, somebody who may not open everything searches its first 10,000 matches, and the count is of the site's items they may open, never more than the service holds. How many items wait to be
  indexed, and the most fields an item has, are still told to anyone with Settings.
- **An extension.** `createPackagePort().build` is given who asks, and answers with why it refuses. It counts every item that would be in the package, those below a picked page or folder included. Something the package refers to and
  doesn't hold is named only where the person may open it. The forms of a site bundle are code, so they need Code too. Both downloads ask it: the Created view's and the Management API's.
- **Drafts.** A page or Library item never published was already in the package with `published: false`. A download now says how many there are (`crombolo-drafts`), and the Created view and `crombolo extension build` say it in words. Opening a draft asks what opening
  the page asks, so nothing more is needed to have one.
- **The command line.** `crombolo extension build` and `crombolo index` run on the site's own server as its operator, and reach everything, as before.
- **No migration and no new command.** `docs/permissions.md`, "What Settings reaches"; `docs/search.md`, "The Search indexes screen"; `docs/bundles.md`, "The package is built on download, never stored".
