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

- [x] *Preview* opens the app in the preview window with *Page tools* beside it, and in a tab where it cannot be framed.
- [x] A click opens the field, by the rules of story `582`, in each language and in a workspace.
- [x] Only the site's own back office can talk to the script, which does nothing on the live site.
- [x] Saving redraws the app's page.
- [ ] Both example sites do it, with a browser test on the Next.js one.
- [x] No command: it adds no operation.
- [x] `delivery-api.md`, `next-integration.md` and release notes.

## Implementation

- **The proof** (2026-12-26, Chromium 153, the app and the back office on two `https` sites): with `SameSite=None; Secure; Partitioned`
  on Next's Draft Mode cookie and on the token's, the frame shows the draft, also with third-party cookies blocked in the browser's
  settings, and the live site in a tab stays live. With the cookies as they were, a browser that blocks them shows the live site. No
  other sign-in is needed. Firefox (from 141) and Safari (from 26.2) take such cookies by their documentation; neither was run.
- **The preview window** (`in=app`): its frame is sent on to the app with a new token, for an editor who may preview the page. The
  app is told to be there by its script's answer, since a browser does not say that a frame was refused
  (`plugin/app-preview-frame.js`): two seconds after a load with no answer, the window goes to the app. Seen with an app that
  sends `X-Frame-Options: DENY`, in 2.6 seconds. Nothing of the frame is seen meanwhile.
- **The script** (`app-page-script.ts`) shares what draws and picks with Crombolo's own (`developer-page.ts`). It is told the words and
  pictures of the page's fields (`fields-said.ts`, `app-page-tools.ts`), by number, of what this person may open alone.
- **A workspace:** the token an app is given names the workspace, and its reads are of that workspace's drafts while the editor may
  preview there. It is the token there was, with one more thing said in it.
- **Languages:** the page is found by its address in the app, so moving to another language in the app moves the panel. On a site whose
  languages have host names, the app was sent the path with the host in it; now without.
- **The scaffolded Next.js site** has `<PageTools>` too.
- **Shown nowhere else:** the *Visitor* choice is not in the window for an app, which signs its own members in.
- **Browser test:** `tests/browser/app-preview.ts`, run by `scripts/next-smoke.ts` on the Next.js Harbourstone where CI runs the
  browser suite. There the two are on two ports of `localhost`, over `http`.
