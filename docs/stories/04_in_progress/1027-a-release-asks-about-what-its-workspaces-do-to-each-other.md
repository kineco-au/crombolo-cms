# 1027 — A release asks about what its workspaces do to each other

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As a publisher, I want a release to ask me about what its workspaces change of each other’s, so that I can agree to it there and publish them together.

## Context

Found while `967` was built, 2026-12-29. The first two are from reading the code, and the third is shown by the pair of two orders in `tests/published-together.test.ts`. Reproduce each first, and say so where one doesn’t hold.

Since `967` a workspace in a release is held to everything it would be asked if it were published after the others. What it would be asked about is weighed against Main as it is before the release (`packages/server/src/workspace-acceptance.ts`), so what comes of the others isn’t in the list to tick.

- **Two workspaces with different times for one page** are refused in the release. The command line can accept it, and publishing one first works, but the release’s own list doesn’t offer it. The same goes for the other things a publish alone asks about.
- **Blocks changed in different languages of one field** are refused together, though they are merged one after the other (`betweenThem` in `packages/content/src/workspace-merge-run.ts`, `mergedField`).
- **Two orders of the same pages:** the last one stands, together or one after the other, and nothing says so.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] What a workspace in a release would be asked about after those before it is in the release’s list to accept, naming both, on the screen and in `crombolo release`. It uses the list that is there: no new screen.
- [ ] Agreed to as a release is scheduled, it holds at its time, as `969` has it.
- [ ] Blocks changed in different languages of one field are published together as they are one after the other.
- [ ] An order replaced by another workspace’s is said before it is published, together and one after the other.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
