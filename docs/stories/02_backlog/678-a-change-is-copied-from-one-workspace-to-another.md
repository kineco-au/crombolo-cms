# 678 — A change is copied from one workspace to another

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L
**Depends on:** 677

## Story

As an editor, I want to copy one changed page, file or item from one workspace into another, so
that work begun in the wrong workspace, or needed in two, isn't made again by hand.

## Context

Today a change moves between workspaces only by making it again. `crombolo workspace pull` brings
changes from another site, merged ones or a whole workspace, never one item and never between
two workspaces of the same site.

The pieces exist:
- a file change is one `workspace_file` row;
- a page change is the workspace's own version of the page, and since story `436` two
  workspaces may make the same new page and it merges once;
- change transfer (stories `403`, `434`, `606`) already finds what a change needs that the
  receiving side lacks, and names it.

## Decisions to take when planning

- **Copy or move:** a move also undoes the change in the first workspace (`677`).
- **What it depends on:** a type, block or media item made only in the first workspace is brought
  along and named, or the copy is refused naming it.
- **The target already changed the item:** refused, replaced after asking, or a conflict settled on
  the merge screen.
- **The words and where it is offered:** beside *Undo change* in the Changes panel, on the item's
  screen and in its tree menu; a board approved before building.

## Acceptance criteria

- [ ] A changed page, file or other item a workspace lists can be copied into another workspace of
      the same site, by someone who is a member of both and may change that item.
- [ ] A page the first workspace made arrives under the same key, and merges once whichever
      workspace merges first.
- [ ] What it depends on is handled as decided, and named either way.
- [ ] Refused, naming why: into a workspace that is read only (sent for approval, or staged), into
      Main, code files where code is locked, and where the person may not change the item.
- [ ] The target already holding a change to the item is handled as decided.
- [ ] Recorded in both workspaces' history, naming the other.
- [ ] `crombolo workspace copy <from> <to> <page or path>` with `--json` (and `--move` if decided),
      and the same through the remote protocol; the MCP tools class the verb.
- [ ] Tests on both databases: a changed page, a new page, a type, a template, a file; each
      refusal; a dependency; the target already changed; the command. A browser test of the action.
- [ ] `docs/workspaces.md`, the CLI reference and the release notes.
