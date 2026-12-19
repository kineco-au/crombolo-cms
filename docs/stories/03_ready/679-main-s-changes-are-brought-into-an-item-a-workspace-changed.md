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

## Decisions

Taken 2026-12-19, planning this story.

- **A clash is asked there and then.** Bringing Main's changes into one item opens a screen for
  that item listing each field or block of lines both changed, with *Keep mine* or *Keep Main's*,
  as the merge screen does. Everything else from Main comes in without asking, and nothing is left
  to settle later.
- **The mark shows in the Changes panel and on the item's screen,** not in the trees. On the screen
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
- [ ] Where both changed the same lines or field, each is asked there and then with *Keep mine* or
      *Keep Main's*; the mark goes once the item is up to date.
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
- [ ] A design board for the mark and the action, approved before it is built.
- [ ] `docs/workspaces.md`, the CLI reference and the release notes.
