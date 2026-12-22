# 721 — A preview from a workspace shows the workspace's draft

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** —
**Depends on:** —

## Story

As an editor working in a workspace, I want *Save and preview* to show the page as my workspace has
it, so that I can check my change before I send it.

## Context

Found building story `716`, 2026-12-22, and split from it by the maintainer's choice. `716`'s *Save
and preview* on a covered page saves into a workspace and opens the preview, but the preview renders
the draft from Main: `renderPreview` and `draftModel` in `packages/server/src/server.ts` read Main's
draft. Every preview opened inside a workspace does the same today, so this is a gap in previews, not
in `716`'s buttons.

A workspace's published view already renders in its own process (stories `378`, `717`, `719`); the
draft preview needs the same: the workspace's draft of the page, with the workspace's templates and
views.

## Decided

Maintainer, 2026-12-22:

1. **Drafts throughout.** A preview opened in a workspace shows the workspace's draft of every page
   reached from it, as Main's preview does: a page the workspace has not changed shows Main's draft.
   The workspace's site (story `379`) keeps showing what would go live at the merge.
2. **A preview link made in a workspace shows its draft** (story `368`), as one made in Main shows
   Main's. It no longer opens the page on the workspace's site.

Taken as defaults, not asked:

- **Who may preview:** whoever may open the workspace in the back office: its members, its approvers
  (story `666`) and an administrator who asks (story `401`).
- **It renders with the workspace's templates, views, stylesheets and scripts,** in the workspace's
  process (stories `378`, `717`, `719`), and stops with the other previews when the site is short of
  memory (story `699`).
- **No new command:** a preview is looked at in a browser, and story `368` gave its link none.
- **A merged or discarded workspace's preview** answers as a preview of a page that is gone.

## Acceptance criteria

- [ ] A preview opened in a workspace shows that workspace's draft of each page reached from it,
      its changed templates and views included.
- [ ] `716`'s *Save and preview* into a new or chosen workspace opens that workspace's draft.
- [ ] A preview in Main is unchanged.
- [ ] Someone who may not see the workspace gets no preview of it.
- [ ] A preview link made in a workspace shows the workspace's draft.
- [ ] Tests on both databases, and a browser test of the preview from a workspace, run in CI.
- [ ] `docs/workspaces.md` ("The preview link" included) and the release notes.
