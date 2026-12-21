# 626 — Analytics on a front end built apart

**Epic:** F — Headless · **Priority:** should · **Size:** S · **Release:** 1.0
**Depends on:** 602

## Story

As a developer whose site is drawn by Next.js or a single-page app, I want the analytics tool set up in
Crombolo to count our pages too, so that editors see the same figures and the ID is kept in one place.

## Context

Split from `602` on 2026-12-16, which holds the decisions that apply here. Crombolo adds its script only
to pages it renders, so a front end built apart has to place it. The figures need nothing more: they are
asked for by address, and a page's address is known whichever front end draws it.

## Decisions

Maintainer, 2026-12-21:

1. **The script is served by Crombolo,** from the CMS's address, which the Delivery API answer gives. The
   front end's content security policy allows that address and the tool's.
2. **The website is named by `Start-Item`,** as the Delivery API's other calls are. Without it, the
   answer is for the site's default.
3. **Page changes are counted one way.** Crombolo's script turns off each tool's own history tracking,
   and counts a page on `crombolo.analytics.page()`. The Next.js component calls it on each route change,
   and a single-page app calls it from its router.
4. **Access follows the Delivery API's own rule:** public where it is public, the API key where the site
   requires one.

## Plan

1. **The Delivery API** answers the setup for the website asked about: the tool, its public ID, the
   script's address and whether to wait for consent. Never the key, nor that there is one. It says
   there is none where nothing is set up, and is cached as its other answers are.
2. **The same script as `602`'s,** served by Crombolo or bundled, with the same
   `crombolo.analytics.allow()` and `refuse()`, so a banner is written once.
3. **`@crombolo/next-integration`** gets a component that asks for the setup and places the script.
4. **A page changed without loading one** is told to the tool once for each change: by the Next.js
   component itself, and in a single-page app by a call the developer makes when its route changes.
5. **Not in a preview.** A front end showing a draft places nothing.
6. **Both examples use it:** `harbourstone-next` and `harbourstone-spa`.

**Risks.**
- **A tool that notices page changes by itself** would count each twice. Check each tool's setting for it.
- **A front end's own content security policy** has to allow the tool's address, and Crombolo's for the
  script. The docs say which.

## Acceptance criteria

- [ ] The Delivery API gives the tool, public ID and consent for a website, and none where nothing is
      set up. A test holds that no key or other secret is in it.
- [ ] With the component in its layout, a Next.js front end counts each page once, on loading and on
      moving between pages.
- [ ] A single-page app does the same with the call the docs show.
- [ ] Nothing is fetched or sent before consent, nor in a preview, checked in a browser.
- [ ] The Analytics tab shows figures for a page drawn by a front end built apart.
- [ ] It works with every tool built by then, and `docs/analytics.md` and the headless docs say how.

**No CLI command of its own:** nothing here is an operation. `crombolo analytics show` says what is set up.
