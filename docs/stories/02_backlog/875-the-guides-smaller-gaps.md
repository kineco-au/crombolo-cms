# 875 — The guides' smaller gaps

**Epic:** O — Building a site · **Priority:** could · **Size:** L · **Release:** 0.119.0
**Depends on:** 870, 918, 946, 1125

## Story

As someone running a site with Crombolo, I want its guides to cover the smaller things too, in my language, so that I can find each one
where I would look.

## Context

Asked for by the maintainer, 2026-12-26, from the same comparison as `874`, and put off to the release after it. `870`, which moved everything about a person's account to a page of its own, is done.

Read in `sites/crombolo-demo/docs` on the 0.118.0 branch, 2026-12-31. No step of a guide was run.

- There are 14 guides, about 17,200 words, and 50 walkthroughs. Every walkthrough has its Spanish.
- Of the guides, *Forms* and *Server code* have theirs. The other 12 don't.
- No Spanish speaker has read the walkthroughs. The maintainer asked for a check of their consistency here, and not for a reader yet.

**Each gap, and whether it is still one:**

| Gap | Today | Still a gap |
|---|---|---|
| Limiting someone to part of the site | *Users and groups* says only that where in the tree someone starts stays with each environment | Yes |
| Two-factor sign-in | One line in *Operations* (`users reset-2fa`), and mentions in *Configuration* and *Remotes* | Yes |
| Command-line tokens (`crombolo tokens new`, `list`, `revoke`) | In no guide | Yes |
| Search engine settings from the command line (`crombolo seo show`, `set`, `unset`) | In no guide | Yes |
| Blueprints (`crombolo content blueprint new`, `list`, `remove`) | In no guide or walkthrough, only in `docs/building-a-site-from-the-cli.md` | Yes |
| A picture for each language (`crombolo media update --culture`) | One line in *Move media in and out* | Yes |
| *Schema as code* says `languages remove` is refused while a page has a version in the language | Wrong since `839`, and `946` changes it again | Yes, a mistake |
| Guides without Spanish | 12 of 14 | Yes |

## What it waits for

- **Firm, any time:** the first three gaps.
- **Waits:** the others wait for `918`, `946` and `1125`, which rewrites every guide and walkthrough that works in Main.
- **Later in this release:** `1231`, `1233`, `1234` and `1235` change what some guides say. Each brings its own words, in both languages where there are two.

## To decide

**Whether the Spanish guides are a story of their own.**

| | Means | For | Against |
|---|---|---|---|
| **A, a story of their own** | This story fills the gaps. Another translates the 12 guides, after the last story that changes one | This one is size M and can go early. Nothing is translated twice | One more story, and the guides stay English a little longer |
| **B, here, as written** | One story does both | Nothing to split | It can't close until every other story that touches a guide has, and it is mostly translation |

I recommend A. The check of the 50 Spanish walkthroughs and the list of terms go with the Spanish.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Any time.** *Users and groups* gets two parts: limiting someone to part of the site (where they start, languages, a page's own permissions with `crombolo users groups access`), and two-factor sign-in. *Remotes* gets command-line tokens: who may make one, `CROMBOLO_TOKEN`, how long it lasts, taking it away.
2. **Read the guides again once `1125`, `946` and `918` are in.** Then *Work on pages from the command line* gets search engine settings, and *Schema as code* loses its wrong line.
3. **Two walkthroughs,** each with its Spanish, as `tests/docs-site.test.ts` refuses one without: *Start pages from a blueprint*, and *Use a different picture for each language*.
4. **What goes to the story split off:** a list of terms, English to Spanish, in `docs/testing.md` beside "The walkthroughs", from the back office's own Spanish; the 50 walkthroughs checked against it; the 12 guides written by it; and a test that every guide has its Spanish, which fails first with the 12 names.

Each text is shown to the maintainer before it goes in, a few at a time.

**Tests, failing first.** `docs-site.test.ts`, `docs-commands.test.ts` and `crombolo-demo.test.ts` count and read the guides. The new test names each command of the table and the guide that must show it, and fails for those shown nowhere.

**What is risky.** A step that reads well and doesn't work. Each is run as written against a new site before its text is shown.

## Acceptance criteria

- [ ] Each gap in the table but the Spanish guides is filled, in the guide or walkthrough named in the plan.
- [ ] *Schema as code* says what removing a language does after `946`.
- [ ] Each step is run as written, and its result is what the text says (`docs/testing.md`, "The walkthroughs").
- [ ] The text of each is shown to the maintainer and agreed before it goes in.
- [ ] The two new walkthroughs, and any change to *Forms* or *Server code*, have their Spanish.
- [ ] The Spanish of the other guides, the list of terms and the check of the Spanish walkthroughs are in a story of their own.
- [ ] No new command: these show the ones there are. Nothing is written to the database, so there is nothing to test on two of them, and no operation joins the pairs of `938`.
- [ ] The release notes have a line.

## Size

M without the Spanish guides, and L with them. No design board.
