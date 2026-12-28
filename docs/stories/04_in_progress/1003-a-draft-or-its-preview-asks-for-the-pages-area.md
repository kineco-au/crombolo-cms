# 1003 — A draft or its preview asks for the Pages area

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 989

## Story

As someone who decides who opens pages, I want drafts, previews and preview links to ask what the page itself asks, so that a group without Pages can’t read what isn’t published.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Reproduced (see Implementation).

**Security, medium.** `canReadDocumentAt` in `packages/api-management/src/authorization.ts` asks for the site area, the start folder and Read, and not the Pages area, which every page route of the back office asks and `docs/permissions.md` says is what opens pages. It decides preview links, drafts, the delivery API’s preview, Page tools, page sharing, analytics and
browsing the live site. The e-mails about pages ask less still. The built-in *Translators* group has the site area and Read without Pages, so on a new site one of them with a page’s id gets a working link to its unpublished draft, members-only pages included.

**Decided by the maintainer, 2026-12-28:** somebody without Pages may preview a page, its draft included, while it is in an open translation job shared with them or a group of theirs. Every other page is refused, and so is that one once the job is done or cancelled. A site that wants its translators to see every page gives the group Pages.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Each of these is refused to somebody without Pages, as one that isn’t there, tried as a Translator on a new site.
- [x] A page in an open job shared with somebody can be previewed by them, in the job's workspace and as it was sent, and no page above, below or linked from it. Their start folder and Read are asked as before.
- [x] A preview link they made stops working when the job is done, cancelled or no longer shared with them.
- [x] The job gives them the preview, and `docs/translation.md` and `docs/permissions.md` say what they may see.
- [x] E-mails about pages go only to people who may open them.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **Shown first** by `tests/shared-page-preview.test.ts`, as one of the *Translators* of a new site: a preview link was made for any page and showed its draft, and the search-result preview and sharing of any page
  were answered. A link went on after its job was cancelled. `tests/content-notifications.test.ts` shows an e-mail sent about a page to somebody whose groups no longer open pages. The walk of `989` failed for the six
  routes left to this story.
- **`canReadDocumentAt` asks for *Pages*,** so everything it decides does. `readsDocumentAt` is the same without *Pages*, for the one exception.
- **The exception is one place,** `packages/server/src/page-previews.ts`, which everything that shows a draft in a preview asks: links, the back office's preview, one in the app, a File's, and Page tools. The rest (sharing,
  analytics, the live site, what a server action reads) asks `canReadDocumentAt` alone.
- **Asked each time.** A used link is asked again on every request, for its page and place, so it ends with the job, wherever the link is used.
- **As it was sent** is Main's draft: a job keeps the texts it sent, not a version of the page. A text changed since is marked on the job already.
- **In the workspace** only the job's own: another workspace they are in shows them nothing of the page.
- **Whom it is shared with,** and not who sent it: sending needs *Pages* already.
- **The job offers it** (*Preview*, *Preview translation*), on the list of its pages. No new screen.
- **E-mails** ask `canReadDocumentAt`, and the job is no exception there.
- **No migration and no new command.** `docs/translation.md`, "Previewing a page you were sent"; `docs/permissions.md`, "Drafts and previews".
