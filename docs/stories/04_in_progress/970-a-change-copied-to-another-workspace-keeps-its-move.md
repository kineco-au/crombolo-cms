# 970 — A change copied to another workspace keeps its move

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want a page I moved to stay moved when I copy or move the change to another workspace, so that nothing is lost on the way.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

`copyPage` in `packages/server/src/workspace-copy.ts` ignores the answer to its move. A move to the top level names the root, which a workspace may not hold, so it isn’t made, and the answer is success. With *Move* it is then undone in the first workspace too. A move beneath a page only the
first workspace made goes the same way. `workspace-give.ts` handles the top level rightly.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A move to the top level arrives, copied or moved.
- [ ] A move beneath a page only the first workspace holds brings that page, or is refused by name with nothing changed in either.
- [ ] Nothing in a copy ignores an answer that says no.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
