# 673 — A workflow covers media, the Library, types and code, and settings

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 1.0
**Depends on:** 664

## Story

As a site's owner, I want a workflow to cover a kind of thing as well as pages, so that a new
image, a changed type or a setting is approved by the people responsible for it.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Design board, approved 2026-12-19: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 6.

A workflow's `appliesTo` names branch roots and content types, so it covers pages only. Media, the
Library, types, code and settings in a workspace merge without approval.

## Decisions

- **Kinds:** Media, Library, Types and code, Settings. A workflow covers everything of a kind it
  names, beside any pages it covers.
- **A workspace changing a covered kind needs that workflow's approval,** even with no page in it.
- **What no workflow covers rides along,** shown to the approvers of what is covered.
- **No publisher's skip** for a workflow's kinds (`671`).
- **Words, approved:** "Everything in", "Media", "Library", "Types and code", "Settings".

## Decision to make before starting

How a workflow's file names the kinds, for example `appliesTo: { kinds: ['media'] }`, and whether
more than one workflow may cover the same kind. Recommended: that shape, and one workflow per kind,
as one per branch root and per content type today.

## Acceptance criteria

- [ ] The schema reads and writes the kinds; a kind named twice is refused on load and in the
      editor, as a branch root named twice is.
- [ ] The workflow editor's Covers box has *Everything in* with the four kinds.
- [ ] A workspace's covering workflows include each whose kind it changes, by the same mapping a
      merge's permissions use (`areaOfFile`, `docs/permissions.md`): types, data types, forms,
      templates, shared code, stylesheets and scripts are Types and code; webhooks and the
      Settings cards' values are Settings.
- [ ] The request groups those changes under their workflow (`666`).
- [ ] `crombolo workflows new --kind <kind>…` and `crombolo workflows show` name them.
- [ ] Tests on both databases: a workspace of media only needs the media workflow; a kind beside
      pages; a kind covered twice refused.
- [ ] `docs/workflows.md`, "What it covers"; `docs/schema-as-code.md`; release notes.
