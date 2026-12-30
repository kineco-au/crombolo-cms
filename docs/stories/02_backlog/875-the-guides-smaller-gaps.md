# 875 — The guides' smaller gaps

**Epic:** O — Building a site · **Priority:** could · **Size:** L · **Release:** 0.118.0
**Depends on:** 870, 918, 946, 1125

## Story

As someone running a site with Crombolo, I want its guides to cover the smaller things too, in my language, so that I can find each one
where I would look.

## Context

Asked for by the maintainer, 2026-12-26, from the same comparison as `874`, and put off to the release after it. Waits for `870`, which
moves everything about a person's account to a page of its own.

- *Users and groups* doesn't say how to limit someone to part of the site.
- Two-factor sign-in is hardly mentioned, and command-line tokens not at all.
- Nothing shows a page's search engine settings from the command line, blueprints, or a different picture for each language.
- All 49 walkthroughs have their Spanish. Of the 15 guides, 2 do.
- No Spanish speaker has read the walkthroughs, 49 by 2026-12-29. The maintainer asked for a check of their consistency here, and not for a reader yet.

## Plan

**Today** (`sites/crombolo-demo/docs`): 49 walkthroughs, each with its Spanish, and 15 guides, about 16,800 words, of which *Forms* and *Server code* have theirs. So 13 guides lack it. The gaps the story names are still there:

| Gap | Where it goes | Wrong if written before |
|---|---|---|
| Someone limited to part of the site | *Users and groups* | — |
| Two-factor sign-in; now a line in *Operations* | *Users and groups* | — |
| Command-line tokens (`crombolo tokens new`, `list`, `revoke`) | *Remotes* | — |
| Search engine settings from the command line (`crombolo seo`) | *Work on pages from the command line* | `1120` |
| Blueprints | a walkthrough | `1114`, `1120` |
| A picture for each language | a walkthrough | `1114`, `946` |

*Schema as code* also says a language can't be removed while a page has a version in it, which hasn't been so since `839`; `946` changes it again.

`1125` rewrites every guide and walkthrough that works in Main, about 28 walkthroughs and 8 guides, in both languages where there are two. So:

1. **Any time:** the first three gaps, and the Spanish of *Configuration*, *Extensions* and *Site tables*, which `1125` leaves as they are.
2. **After `1125`, `946` and `918`:** the other three, the Spanish of the ten other guides, and the check of the 49 Spanish walkthroughs.
3. **One list of terms,** English to Spanish, in `docs/testing.md` beside the walkthroughs, from the back office's own Spanish. The check goes by it.

Each text is shown to the maintainer before it goes in, a few at a time.

**Tests:** `tests/docs-site.test.ts`, `docs-commands.test.ts` and `crombolo-demo.test.ts`, which count and read the guides; a test that each guide has its Spanish, failing first; each step run as written.

**What may break:** nothing a site stores.

**Order:** the last of this release's words, before `1100`. No operation is added. Size L, most of it the Spanish, which can be a story of its own.

## Acceptance criteria

- [ ] Each Spanish walkthrough says what the English says, names buttons and screens as the back office does in Spanish, and has one word for each term throughout.
- [ ] The text of each is shown to the maintainer and agreed before it goes in.
- [ ] Each step is run as written, and its result is what the text says (`docs/testing.md`, "The walkthroughs").
- [ ] Each of the points above is in a guide or a walkthrough.
- [ ] Every guide has its Spanish, those of `874` included.
- [ ] No new command: these show the ones there are.
