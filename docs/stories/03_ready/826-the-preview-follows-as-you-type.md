# 826 — The preview follows as you type

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** L · **Release:** to be decided
**Depends on:** 582

## Story

As an editor, I want the preview to show my changes as I type them, so that I can try some words before I save any.

## Context

Decided 2026-12-25, planning story `582`: there the page is redrawn when a draft is saved. Without a save, the server has to
draw values nobody has saved, in Main and in a workspace's own process.

To plan before building: how often the page is redrawn, which matters on a small instance; how it says that what it shows is
not saved; and that nothing unsaved is kept or reaches anyone else.

## Acceptance criteria

- [ ] A change typed in *Edit* shows on the page shortly after typing stops, with nothing saved and no version made.
- [ ] The page says that it shows unsaved changes.
- [ ] Nobody else is shown them, and a visitor's page is unchanged.
- [ ] It works in Main, in a workspace and in each language.
- [ ] No command: it adds no operation.
- [ ] Tests, docs and release notes.
- [ ] *Page tools* shows *Publish* to someone who may publish the page and not edit it, its fields read-only, as the
      page's own editor does (decided 2026-12-26).
