# 1003 — A draft or its preview asks for the Pages area

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 989

## Story

As someone who decides who opens pages, I want drafts, previews and preview links to ask what the page itself asks, so that a group without Pages can’t read what isn’t published.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

**Security, medium.** `canReadDocumentAt` in `packages/api-management/src/authorization.ts` asks for the site area, the start folder and Read, and not the Pages area, which every page route of the back office asks and `docs/permissions.md` says is what opens pages. It decides preview links, drafts, the delivery API’s preview, Page tools, page sharing, analytics and
browsing the live site. The e-mails about pages ask less still. The built-in *Translators* group has the site area and Read without Pages, so on a new site one of them with a page’s id gets a working link to its unpublished draft, members-only pages included.

**Decided by the maintainer, 2026-12-28:** somebody without Pages may preview a page, its draft included, while it is in an open translation job shared with them or a group of theirs. Every other page is refused, and so is that one once the job is done or cancelled. A site that wants its translators to see every page gives the group Pages.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Each of these is refused to somebody without Pages, as one that isn’t there, tried as a Translator on a new site.
- [ ] A page in an open job shared with somebody can be previewed by them, in the job's workspace and as it was sent, and no page above, below or linked from it. Their start folder and Read are asked as before.
- [ ] A preview link they made stops working when the job is done, cancelled or no longer shared with them.
- [ ] The job gives them the preview, and `docs/translation.md` and `docs/permissions.md` say what they may see.
- [ ] E-mails about pages go only to people who may open them.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
