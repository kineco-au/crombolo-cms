# 679 — Main's changes are brought into an item a workspace changed

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L
**Depends on:** 677, 678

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

## Decisions

Taken 2026-12-19, planning this story.

- **A clash is asked there and then, in a view.** *Update from Main* on one item brings in what
  only Main changed, then, if both changed a field or block of lines, opens a view in place of the
  item's screen (not a dialog): "Update <item> from Main", *‹ Back*, a *Side by side* /
  *Combined* toggle for the whole view, and a card per clash showing *Mine* and *Main's* with what
  differs highlighted, chosen with *Keep mine* or *Keep Main's*; then *Update* or *Cancel*. A
  file's clash is headed by its lines ("Lines 3 to 4", "Line 9") and has a third choice, *Edit*:
  that block as text to change by hand, starting from mine. Nothing is left to settle later.
- **The Changes panel becomes a list and a view,** built here: the workspace's changes listed on
  the left (name, where, *Changed*, *Made here* or *Removed*, and *Changed in Main*), the selected
  one on the right with its actions (*Update from Main* when Main changed it, *Copy to
  workspace…*, *Undo change*) and what it changed, Main's and mine, side by side or combined, with
  the same toggle. It replaces the row-per-change panel of `677` and `678`; "Changes" heads it in
  the workspace bar.
- **The mark shows in the Changes list and on the item's screen,** not in the trees. On the screen
  it is a short line at the top, with the action; the action is in its Actions menu too.
- **The words:** "Changed in Main" for the mark and "Update from Main" for the action, the name the
  whole-workspace action already has.
- **A read-only workspace** (sent for approval, or staged) still shows the mark, with the action
  shown but disabled. The command line refuses, saying why.

## Acceptance criteria

- [ ] An item the workspace changed is marked "Changed in Main", in the Changes panel and on its
      screen, while Main's copy has changed since the workspace's began; an item it did not change
      is never marked.
- [ ] The action brings Main's changes into the workspace's copy of that item only: a file merged
      three ways as *Update from Main* merges it, a page field by field; nothing else in the
      workspace moves.
- [ ] Where both changed the same lines or field, the update view asks each with *Keep mine* or
      *Keep Main's* (and *Edit* for a file), side by side or combined; the mark goes once the item is
      up to date.
- [ ] The Changes panel is a list on the left and the selected change on the right, with its
      actions and what it changed, side by side or combined; `677`'s and `678`'s tests move to it.
- [ ] In a read-only workspace the mark shows and the action is disabled.
- [ ] Refused, naming why: not a member, may not change the item, the workspace read only, code
      files where code is locked.
- [ ] Recorded in the workspace's audit history.
- [ ] `crombolo workspace update <workspace> <page or path>` with `--json`, the same through the
      remote protocol, and `workspace status` naming each item Main changed; the MCP tools class
      the verb.
- [ ] Tests on both databases: a page, a type, a template, a file; a clash; an unchanged item not
      marked; each refusal; the command in text and JSON. A browser test of the mark and the
      action.
- [ ] As the approved board has it: approvals board artboards 12, 15, 16 and 17, approved
      2026-12-19, with the words listed above and *Edit*.
- [ ] `docs/workspaces.md`, the CLI reference and the release notes.
