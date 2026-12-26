# 840 — Undo says what it can't put back, and keeps a new page as a draft

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** to be decided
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

- [ ] The dialog lists what won't be put back, by name, before it is confirmed: schedules, and drafts where the undo is
      made in a workspace. Nothing is shown where there is none.
- [ ] The preview (`GET changes/{id}/revert`) names lost drafts as well as schedules, as the undo's own answer does.
- [ ] Someone who may publish and unpublish but not delete can undo a change that made pages: those are unpublished, and
      the dialog says *Unpublished* for each. Someone who may delete has them put in the recycle bin, as now.
- [ ] Someone without the right to unpublish is refused, as now, saying why.
- [ ] The change's page says which pages stayed as drafts.
- [ ] `crombolo revert` says and does the same, here and with `--profile`, with `-o json`, each run by a test. No new
      command: it is one that exists.
- [ ] `docs/changes.md` says so, with tests on SQLite and Postgres and release notes.
