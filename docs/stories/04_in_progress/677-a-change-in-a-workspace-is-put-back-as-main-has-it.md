# 677 — A change in a workspace is put back as Main has it

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** none

## Story

As an editor, I want to put one changed item in my workspace back as Main has it, a page or a
file, so that I can undo one change without editing it back by hand or discarding the workspace.

## Context

Today the workspace's Changes panel drops a page's change ("Drop this change",
`DELETE /{key}/changes/{page}`, `docs/workspaces.md`). Files the workspace changed (types,
templates, forms, components, stylesheets and scripts) are listed as "changed" with nothing to
undo them, and the command line has no way to drop one change: `crombolo workspace discard`
throws the whole workspace away.

With approvals per workspace (`664`–`676`), a reviewer can reject one item; putting just that item
back and sending the rest again is the quickest way through.

## Decisions

Taken 2026-12-19, planning this story; drawn on the approvals board, artboards 7, 12 and 13.

- **"Undo change"** for pages and files alike, replacing "Drop this change".
- **Offered** in the Changes panel, in the actions of a changed item's own screen, in the tree
  menu of an item marked as changed, and on each rejected row of a sent-back workspace (`667`).
- **It asks first,** with `ask()`: "Undo the changes to <item>?", *Undo change* or *Cancel*. The
  command line does not ask.

## Acceptance criteria

- [ ] Any item the Changes panel lists, page or file, can be put back as Main has it; a page or
      file the workspace made is removed from it.
- [ ] Putting back a file clears the conflict it had with Main, and the item's mark in the trees.
- [ ] Refused, naming why, while the workspace is read only (sent for approval, or staged), and
      for anyone who could not change that item in the workspace.
- [ ] A type put back that pages in the workspace still use is refused, naming them, as a discard
      is (story `434`).
- [ ] The change is recorded in the workspace's history, so it can be seen who put what back.
- [ ] `crombolo workspace revert <workspace> <page or path>`, with `--json`, and the same through
      the remote protocol.
- [ ] Tests on both databases: a page, a type, a template and a file made in the workspace; the
      refusals; the command. A browser test of the panel's button.
- [ ] Offered where the decisions place it, the rejected row once `667` is built; the words as above.
- [ ] `docs/workspaces.md`, the CLI reference and the release notes.
