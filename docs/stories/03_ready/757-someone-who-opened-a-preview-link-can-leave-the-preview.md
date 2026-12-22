# 757 — Someone who opened a preview link can leave the preview

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S
**Depends on:** 738

## Story

As someone sent a preview link, I want to see that I am in a preview and be able to leave it, so
that an enquiry or a purchase I mean is not quietly held back.

## Context

A used preview link (story `368`) shows drafts for 30 minutes. Since story `738` that browser is in
a preview on the whole site, as a back-office preview is, so that what a developer wrapped is
intercepted there. An editor has *Exit preview*. A link's holder has no sign-in and no button: the
page looks like the live site until a card says something was intercepted. The docs tell people to
open links in a private window.

## Decisions

Open, to be asked when this story is planned:

1. **What the holder sees:** a small bar saying it is a preview, with *Exit preview*, on every page
   while the link lasts (proposed); or the same only once something has been intercepted.
2. **Links into a workspace** get it too (proposed). Needs a design board either way.

## Acceptance criteria

- [ ] A link's holder sees that the page is a preview, as designed, on every page while it lasts.
- [ ] Leaving ends the preview at once: the live site, its forms and its checkout, and the visit's
      temporary records are destroyed.
- [ ] It is not in the page for a visitor of the live site, and in no cache.
- [ ] It works with no JavaScript.
- [ ] No command: a preview is looked at in a browser.
- [ ] Tests on SQLite and Postgres, and a browser test.
- [ ] `docs/rendering.md`, `docs/workspaces.md` and the release notes.
