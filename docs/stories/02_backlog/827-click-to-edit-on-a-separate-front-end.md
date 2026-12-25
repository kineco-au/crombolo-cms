# 827 — Click to edit on a separate front end

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** L · **Release:** 0.114.0
**Depends on:** 582

## Story

As an editor of a site whose pages a Next.js app or a single-page app draws, I want to click a part of its preview to edit it,
as I can on pages Crombolo draws.

## Context

Split from story `582` by the maintainer, 2026-12-25. On these sites *Preview* opens the app in a tab of its own
([`delivery-api.md`](../../delivery-api.md), "The Preview button"), outside the preview window, so *Page tools* has nowhere to show.

Taken as defaults, not asked:

- **Preview opens the app inside the preview window.** A tab of its own stays in the button's menu, and is what opens where the
  app cannot be shown inside another site.
- **The app adds one small script,** which matches the words and pictures on the page with the page's fields. The Next.js
  package (`@crombolo/next-integration`) includes it; another app adds one line. Where a match is unclear, the app can name the field.
- ***Edit*, *Data* and *Head*** alone: the other tools look inside Crombolo's own drawing of a page.

**The risk.** Browsers block some cookies in a frame on another site, and Next.js keeps its Draft Mode in one.

## Plan

1. **Prove first** that an app on another address shows its preview in the frame, and bring it to the maintainer if it needs
   another way to sign in to its preview.
2. **The preview window** shows the app.
3. **The script,** then the Next.js package and both example sites, `harbourstone-next` and `harbourstone-spa`.
4. **Docs,** with what an app must allow to be shown in the frame.

## Acceptance criteria

- [ ] *Preview* opens the app in the preview window with *Page tools* beside it, and in a tab where it cannot be framed.
- [ ] A click opens the field, by the rules of story `582`, in each language and in a workspace.
- [ ] Only the site's own back office can talk to the script, which does nothing on the live site.
- [ ] Saving redraws the app's page.
- [ ] Both example sites do it, with a browser test on the Next.js one.
- [ ] No command: it adds no operation.
- [ ] `delivery-api.md`, `next-integration.md` and release notes.
