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

Taken 2026-12-22:

1. **On every page while the link lasts:** a small label in the bottom-left corner, "Preview" and
   *Exit preview*, opposite the "Intercepted, not performed" card; on a phone, above the card.

Settled with the design, told to the maintainer:

2. **A link into a workspace** has it too, naming the workspace: "Preview of Spring".
3. **Leaving** goes to the same page on the live site, or its home page where it has none, and
   destroys the visit's temporary records.
4. **An editor previewing from the back office** keeps the bar they have and does not see it.

## Design

"Someone who opened a preview link can leave the preview" and "On a phone, from a link into a
workspace", on the board "Story 645: server actions in the back office"
(https://claude.ai/artifact/RpLqH6Hy5e7nebncCjUi3Q). Approved
2026-12-22.

## Acceptance criteria

- [ ] A link's holder sees that the page is a preview, as designed, on every page while it lasts.
- [ ] Leaving ends the preview at once: the live site, its forms and its checkout, and the visit's
      temporary records are destroyed.
- [ ] It is not in the page for a visitor of the live site, and in no cache.
- [ ] It works with no JavaScript.
- [ ] No command: a preview is looked at in a browser.
- [ ] Tests on SQLite and Postgres, and a browser test.
- [ ] `docs/rendering.md`, `docs/workspaces.md` and the release notes.
