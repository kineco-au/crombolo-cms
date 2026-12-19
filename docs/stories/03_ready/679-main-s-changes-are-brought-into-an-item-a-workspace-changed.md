# 679 — Main's changes are brought into an item a workspace changed

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L
**Depends on:** 677

## Story

As an editor, I want to see when Main has changed an item my workspace also changed, and bring
Main's changes into my copy of just that item, so that I'm working on the latest and don't meet
every difference at once at the merge.

## Context

*Update from Main* (`POST /{key}/update`, `crombolo workspace sync`) brings in everything Main
changed, at once, and only for files: each is merged three ways, and where both sides changed the
same lines the workspace keeps its own and the file is a conflict to answer. A page changed in
both places is only met at the merge, field by field (story `439`), where
`rebaseWorkspacePage` begins it again from Main's latest with each answer. Nothing marks an item
Main changed after the workspace did; `crombolo workspace status` says it in aggregate.

Only items the workspace itself changed are in scope: an item it did not change already reads
Main's.

## Decisions to take when planning

- **Both sides changed the same lines or field:** keep the workspace's and leave a conflict to
  answer, as *Update from Main* does, or ask there and then.
- **Where the mark shows:** the trees, the Changes panel, the item's screen.
- **The words:** for the mark and the action.
- **A workspace that is read only** (sent for approval, or staged): refused, offered again when it
  is open.

## Acceptance criteria

- [ ] An item the workspace changed is marked while Main's copy has changed since the workspace's
      began, wherever the decisions place the mark; an item it did not change is never marked.
- [ ] The action brings Main's changes into the workspace's copy of that item only: a file merged
      three ways as *Update from Main* merges it, a page field by field; nothing else in the
      workspace moves.
- [ ] Where both changed the same lines or field, it does as decided; the mark goes once nothing
      is left from Main.
- [ ] Refused, naming why: not a member, may not change the item, the workspace read only, code
      files where code is locked.
- [ ] Recorded in the workspace's audit history.
- [ ] `crombolo workspace update <workspace> <page or path>` with `--json`, the same through the
      remote protocol, and `workspace status` naming each item Main changed; the MCP tools class
      the verb.
- [ ] Tests on both databases: a page, a type, a template, a file; a clash; an unchanged item not
      marked; each refusal; the command in text and JSON. A browser test of the mark and the
      action.
- [ ] A design board for the mark and the action, approved before it is built.
- [ ] `docs/workspaces.md`, the CLI reference and the release notes.
