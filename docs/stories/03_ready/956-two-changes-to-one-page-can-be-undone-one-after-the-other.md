# 956 — Two changes to one page can be undone one after the other

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want to undo the last change to a page and then the one before it, so that I can go back more than one step.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- **Undo D, then C, both to one page:** C is refused, naming *Revert of D* as in the way, for good (`laterRunsTouching` in `packages/data/src/repositories/transfer-runs.ts`). `docs/changes.md` says a later change since reverted no
  longer stands in the way, and for files it doesn’t (`laterTouching`). Past that, `edited-since` in `packages/transfer/src/revert.ts` would refuse it, as D and its revert wrote later versions.
- **An open edit and somebody’s publish block each other:** the edit began first, then saved a page the publish had changed. Neither can be undone by anyone. `895` closes other people’s open edits on files
  only (`#closeOthersOn` in `packages/data/src/repositories/changes.ts`).

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Changes to one page are undone one after the other, last first, for pages, media and Library items, in Main and in a workspace.
- [ ] A page somebody has saved by hand since is still refused or asked about, as now.
- [ ] An open edit is closed when somebody else’s change takes a page it holds, so that each can be undone.
- [ ] `site revert` on two imports of one page does the same without `--force`.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
