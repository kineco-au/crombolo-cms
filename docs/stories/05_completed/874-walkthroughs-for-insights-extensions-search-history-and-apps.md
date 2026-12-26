# 874 — Walkthroughs for Insights, extensions, search, history and apps

**Epic:** O — Building a site · **Priority:** should · **Size:** L · **Release:** 0.116.0
**Depends on:** —

## Story

As someone choosing or learning Crombolo, I want to read about and try its larger features, so that I know they are there and can use
them.

## Context

Asked for by the maintainer, 2026-12-26, from a comparison by topic of the documented features with the guides, the feature pages and
the commands. These five are built and described in `docs/`, and hardly in the site about Crombolo. `873` has what the last releases
added; `875` has the smaller gaps.

| Topic | Today | To write |
|---|---|---|
| Insights and Google Analytics | nothing | a feature page; a walkthrough in the back office and one on the command line |
| Extensions | a feature page | install one and grant what it asks for, both ways; a guide to writing, checking and shipping one |
| Search | a feature page | synonyms, and what visitors searched for, both ways |
| Page history and scheduling | a page for history alone | a walkthrough in the back office: compare, roll back, schedule, cancel |
| Content for apps | a feature page | make a key, read content with it, take the key away |

## Acceptance criteria

- [x] The text of each is shown to the maintainer and agreed before it goes in. (The English, 2026-12-26.)
- [x] Each step is run as written, and its result is what the text says (`docs/testing.md`, "The walkthroughs"). Clearing
  a schedule published the page until `911`: "cleared, its draft stays a draft and what is live stays as it was" in `tests/schedule-cleared.test.ts`.
- [x] Each walkthrough and the feature page have their Spanish.
- [x] Each is reached from the walkthroughs or guides page, and from its feature's page.
- [x] No key or account of anyone's is in a text, a picture or a test: Google Analytics is shown against a stand-in.
- [x] No new command: these show the ones there are.

## Implementation

- **Walkthroughs** (`sites/crombolo-demo/docs/walkthroughs`, Spanish in `es/`): *Connect Google Analytics* and *See what visitors
  read*; *Add an extension*, *Help visitors find things*, each with its pair in the back office; *Go back, and plan ahead*; *Use your
  content in an app*. "Undo a published workspace in the back office" has the last step `873` left for this story.
- **Guide:** *Write an extension* (`docs/guides/extensions.md`), in English, under *Build*, and linked from the Extensions feature.
- **Feature:** *Insights*, with a picture taken against the stand-in for Google.
- **Run as written:** the command-line ones in `tests/integration/cli-site.integration.ts`; those in the back office by hand on a
  site made from this commit's packed packages. The guide's files were checked, packed, installed and seen on screen the same way.
- **Corrected where a step did something else:** how soon searches are counted and a new search is filled; that **Install** is chosen
  twice, and **Remove** follows **Uninstall**; where **Edit synonyms** is after saving; and which versions to compare.
- **Found:** clearing a schedule publishes the page (`911`).
