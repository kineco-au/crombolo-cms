# 840 — Undo says what it can't put back, and keeps a new page as a draft

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.114.0
**Depends on:** 833

## Story

As someone undoing a published workspace, I want to be told what won't come back before I do it, and to be able to do it
without the right to delete, so that the live site is put right at once with no surprises.

## Context

Two gaps left by story `833`:

- An undo never puts back a schedule the change replaced, and one made in a workspace loses a draft that was on top of a
  live version. The server says so (`notBack`) and `crombolo revert` prints it. The back office's dialog does not.
- Undoing a change that made a page puts the page in the recycle bin, so someone who may publish and not delete is
  refused the undo of all of it.

**Decided** (2026-12-26): the dialog says it beforehand; and for someone without Delete, a new page is unpublished and
stays as a draft, the rest going back.

## Acceptance criteria

- [x] The dialog lists what won't be put back, by name, before it is confirmed: schedules, and drafts where the undo is
      made in a workspace. Nothing is shown where there is none.
- [x] The preview (`GET changes/{id}/revert`) names lost drafts as well as schedules, as the undo's own answer does.
- [x] Someone who may publish and unpublish but not delete can undo a change that made pages: those are unpublished, and
      the dialog says *Unpublished* for each. Someone who may delete has them put in the recycle bin, as now.
- [x] Someone without the right to unpublish is refused, as now, saying why.
- [x] The change's page says which pages stayed as drafts.
- [x] `crombolo revert` says and does the same, here and with `--profile`, with `-o json`, each run by a test. No new
      command: it is one that exists.
- [x] `docs/changes.md` says so, with tests on SQLite and Postgres and release notes.
      (Postgres runs in CI only.)

## Implementation

How it works is in [`changes.md`](../../changes.md#what-a-revert-leaves-story-840).

- **Built:** `readUndo` in `change-undo.ts` reads a change for the person asking, and marks the pages that stay as drafts, so
  the preview, the rights asked, the undo and the workspace all read one answer. `revertRun` takes `drafts`.
- **Lost drafts are worked out from the page's versions** (`notBackOf`), for the preview and the undo alike, where before the
  undo in a workspace found them as it wrote.
- **`GET changes/{id}/revert?inWorkspace=true`** answers for the undo in a workspace, which an administrator may choose. The
  dialog reads both where there is a choice, and says *Its draft, in a workspace*.
- **A schedule is not listed for a page the change made:** it had none before. The one the change gave it goes, where it stays.
- **A Library item stays as a draft too.** Media has one right for changing and deleting, so nothing differs.
- **A page keeps the public access the change gave it** where it stays as a draft.
- **Undone in a workspace,** the first change stays *Published*, as before. The workspace's own page lists such a page under
  *Taken down*.
- **A command line from before** prints "undefined" for such a page in its preview, and undoes it all the same.
