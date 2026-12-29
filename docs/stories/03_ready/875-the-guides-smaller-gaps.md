# 875 — The guides' smaller gaps

**Epic:** O — Building a site · **Priority:** could · **Size:** L · **Release:** 0.118.0
**Depends on:** 870

## Story

As someone running a site with Crombolo, I want its guides to cover the smaller things too, in my language, so that I can find each one
where I would look.

## Context

Asked for by the maintainer, 2026-12-26, from the same comparison as `874`, and put off to the release after it. Waits for `870`, which
moves everything about a person's account to a page of its own.

- *Users and groups* doesn't say how to limit someone to part of the site.
- Two-factor sign-in is hardly mentioned, and command-line tokens not at all.
- Nothing shows a page's search engine settings from the command line, blueprints, or a different picture for each language.
- All 37 walkthroughs have their Spanish. Of the 13 guides, 2 do.
- No Spanish speaker has read the walkthroughs, 49 by 2026-12-29. The maintainer asked for a check of their consistency here, and not for a reader yet.

## Acceptance criteria

- [ ] Each Spanish walkthrough says what the English says, names buttons and screens as the back office does in Spanish, and has one word for each term throughout.
- [ ] The text of each is shown to the maintainer and agreed before it goes in.
- [ ] Each step is run as written, and its result is what the text says (`docs/testing.md`, "The walkthroughs").
- [ ] Each of the points above is in a guide or a walkthrough.
- [ ] Every guide has its Spanish, those of `874` included.
- [ ] No new command: these show the ones there are.
