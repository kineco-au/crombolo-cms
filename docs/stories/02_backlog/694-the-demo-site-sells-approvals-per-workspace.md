# 694 — The demo site sells approvals per workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.106
**Depends on:** 686, 687, 691, 693

## Story

As someone looking at crombolo, I want the demo site to show approvals per workspace as a reason to
choose it, with pictures of it, so that I see what it does without trying it first.

## Context

Asked 2026-12-20, before the release. The demo's feature pages
(`sites/crombolo-demo/content/pages/home/features/`) and the home page's points still describe
approvals per page ("pages that need sign-off are sent for approval"). Each feature page has a
screenshot, taken from the demo at 1,600 by 1,000 pixels and credited in `CREDITS.md`.

## The copy (draft, to approve before it is written)

In the story's approval message; recorded here once approved. Spanish follows the approved English,
as the other pages' does.

## Screenshots

New, from the demo as built, 1,600 by 1,000, credited in `CREDITS.md` with the date taken:
`approvals-inbox.jpg`, `workflow-stages.jpg`, `workflow-in-progress.jpg`, `covered-prompt.jpg`,
`approvals-sent-back.jpg`. Each an image of the media library and the feature page it belongs to.

## Acceptance criteria

- [ ] The approved copy on the pages it names, in English and Spanish; the new feature page in the
      features list and the home page's point.
- [ ] The five screenshots taken from the demo with the built back office, credited.
- [ ] `bun run build:template`; the demo's tests pass.
