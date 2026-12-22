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

## Acceptance criteria

- [ ] A preview opened in a workspace shows that workspace's draft of the page, its changed templates
      and views included.
- [ ] `716`'s *Save and preview* into a new or chosen workspace opens that workspace's draft.
- [ ] A preview in Main is unchanged.
- [ ] Someone who may not see the workspace gets no preview of it.
- [ ] The CLI's preview link (story `368`), where one names a workspace, opens the same; or the story
      says why not.
- [ ] Tests on both databases, and a browser test of the preview from a workspace, run in CI.
- [ ] `docs/workspaces.md` and the release notes.
