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

- [x] A preview opened in a workspace shows that workspace's draft of each page reached from it,
      its changed templates and views included.
- [x] `716`'s *Save and preview* into a new or chosen workspace opens that workspace's draft.
- [x] A preview in Main is unchanged.
- [x] Someone who may not see the workspace gets no preview of it.
- [x] A preview link made in a workspace shows the workspace's draft.
- [ ] Tests on both databases, and a browser test of the preview from a workspace, run in CI.
- [x] `docs/workspaces.md` ("The preview link" included) and the release notes.

## Implementation

Described in [`docs/workspaces.md`](../../workspaces.md#previews-in-a-workspace-story-721).

- **How the preview knows its workspace.** The back office's preview window frames `/<key>` on the
  site, which carries no header, so the workspace travels as a cookie. `GetDocumentByIdPreviewUrl`
  joined `WORKSPACE_OPERATIONS`: asked with the tab's `Crombolo-Workspace` header (716's *Save and
  preview* into a workspace sends it too), it is answered in the workspace, members and approvers
  only, and `PreviewPort.enter(principal)` sets `crombolo_preview_workspace` beside `UMB_PREVIEW`
  (`preview-workspace.ts`: signed with a key derived for it, naming the person, their stamp and the
  workspace; session cookie, honoured 12 hours). Asked in Main it is cleared, and `DELETE preview`
  clears both. The vendored client is unchanged.
- **Rendering.** `findPreviewPlace` (`server.ts`) reads that cookie, or a preview link's, once per
  request; `inWorkspaceSite` then runs the request through `inWorkspaceOf`, the workspace's site
  scope with `drafts: true` (`workspace-site-scope.ts`), so addresses resolve, stylesheets and
  scripts are served and pages render as the workspace has them, in its process where it changed
  a view. `renderPreview` and `draftModel` load the draft with the workspace; `loadDraftNode` now
  sees a page made in the workspace (`repo.sees`), which the process's draft render needed too.
  Read rights on a page made in a workspace come from its own chain (`workspaceDocumentChain` in
  `access.ts`). A workspace's site without `drafts` renders no draft: it shows what would go live,
  where before an editor with the preview cookie on it got Main's draft. A File's preview follows
  the same rules.
- **Refusals.** A workspace merged, discarded or no longer the person's answers the preview as a
  page that is gone (404), never Main's draft. Who may: members, approvers (`looksRound`) and an
  administrator; through the back office's preview address only members and approvers, since the
  Management API's workspace scope admits no one else, so an administrator not in it asks by a
  preview link naming the workspace.
- **The preview link** with `workspace` signs it into the token and cookie and links to the
  workspace's address of the page on the site's own origin; audited *A preview link, in the
  workspace "<name>"*. It no longer hands off to the workspace's site.
- **Not covered:** a preview window already open for the page is focused by Umbraco's client, not
  asked again, so it keeps the side it was opened for until closed (known gap in
  `workspaces.md`); Preview in the site's app (053) reads Main's drafts.
- **Tests.** `tests/workspace-preview.test.ts` (both dialects), the preview-link case in
  `tests/workspace-sites.test.ts` changed to decision 2, `tests/keys-per-workspace.test.ts` counts
  the new query by key; `tests/browser/workspace-preview.browser.ts` (a changed template in the
  workspace, then Main) and two journeys in `tests/browser/covered-save.browser.ts` (716's *Save
  and preview* into a new and a chosen workspace). No migration, no new command.
