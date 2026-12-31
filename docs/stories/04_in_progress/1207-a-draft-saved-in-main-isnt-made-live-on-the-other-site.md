# 1207 — A draft saved in Main isn't made live on the other site

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.1
**Depends on:** —

## Story

As somebody who runs two copies of a site, I want a draft I haven't published on one to stay unpublished on the other however its changes are brought there, so that nothing is made public before I publish it.

## Context

Found 2026-12-31 while mending `1203`, and run on SQLite.

**What happens.**

1. On one site a workspace that makes a page is published. The page is then edited and saved in Main, and not published.
2. On another site, which never had the page, the first change is staged, then the second `into` the same workspace.
3. Neither staging says anything of the draft. Once the workspace is published, the draft's text is live there. Where the second change also took a language down, that language is live too.

Staged and published one after the other, the draft is left behind, and the answer says so.

**Why.** `liveOn` (`packages/server/src/change-transfer.ts`) keeps a draft from what is live here, and a page made in this same workspace isn't live yet. So the draft was taken as the page's content, and went live with it. 0.116.0 has the same check, as read; it was not run there.

## Plan

The rule is `1203`'s: changes staged together end the same as staged and published one at a time. `liveOn` weighs a page made in the workspace as it goes live with it, in each language. A draft of one that goes live is left behind with the note it gets one at a time; a draft of one that is down arrives as before.

Library items have the same check, so they are tried too. A draft of one saved in Main makes no change of its own: it is asked for with what was done since a time (`changes/since`), which sends what is live.

No command, setting or operation is added, and no migration.

## Acceptance criteria

- [ ] A draft saved in Main after the change that made its page, both staged into one workspace, is not live once that is published, and the answer says it was left.
- [ ] The same in several languages; and where the change also takes a language down, that language is down.
- [ ] The same after a page was taken down and brought back.
- [ ] A draft of a page that was taken down arrives as a draft, and one that is published by a later change goes live.
- [ ] Library items end the same way.
- [ ] Each of these staged and published one at a time ends the same as staged together.
- [ ] The tests fail before the change and pass after, on SQLite and Postgres.
- [ ] The release notes of 0.117.1 have it, with what to look for.
