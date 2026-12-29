# 1057 — The back office says what a restored item comes back without

**Epic:** S — Workspaces and changes · **Priority:** could · **Size:** S
**Depends on:** 1041

## Story

As an editor, I want to know before I restore something that what it used is gone, so that I can bring that back too.

## Context

Left out of `1041`, 2026-12-29, as it needs a new dialog.

An item whose type was removed is refused in the back office with the reason, and stays in the bin (`1041`). One that used something else in the bin, such as an image, is restored with nothing said; `crombolo recycle-bin list` and `restore` do say it, as `lacks`. The back office’s dialog for a restore is Umbraco’s own, so saying it there needs one of ours, drawn on a design board first.

## Acceptance criteria

- [ ] The dialog names what the item used that is in the recycle bin, to those who may open it, before it is restored.
- [ ] The same for pages, media and Library items, and for what is below them.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
