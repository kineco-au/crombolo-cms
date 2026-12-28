# 967 — Workspaces published together keep each other’s work

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who publishes several workspaces at once, I want to be told where one undoes another, so that nobody’s edits go without a word.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

Each workspace is checked against Main before anything is written. After the first, each is planned again, and of what that finds only the access findings and three kinds are read (`ASKED_AGAIN` in `packages/content/src/workspace-merge-run.ts`). Conflicts aren’t.

- **One edits a page and the other deletes it:** the edits are published and deleted in one go, or never arrive, and the answer is success. `913` closed only an edit after the page was put in the bin.
- **Both move a page, or both set its times:** the last wins. **One takes it down and the other publishes it:** nothing is said.

Published one after the other, or in a release, each is refused or asked about. `docs/workspaces.md` promises the same here.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Publishing several together refuses or asks whatever publishing them one after the other in that order would, naming both workspaces, and writes nothing.
- [ ] It covers edits, deletions, the bin, moves, orders, times, live and not live, for pages, media, Library items and the dictionary.
- [ ] The preview says it before anyone presses Publish. `crombolo workspace publish "A,B"` says the same.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
