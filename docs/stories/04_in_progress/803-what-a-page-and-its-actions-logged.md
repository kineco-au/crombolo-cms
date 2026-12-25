# 803 — What a page and its actions logged

**Epic:** O — Building a site · **Priority:** should · **Size:** M · **Release:** 0.112.0
**Depends on:** 799, 800, 802

## Story

As a developer on a hosted site, I want to see what my page's code and its actions wrote to the log during a preview, so that I can follow my code without a terminal.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

Added on review, 2026-12-24 (the proposal's open decision 12). A developer on their own machine has a
terminal. One in the back office of a hosted site has the log viewer, which holds every request of
every person, and no way to tell which lines their page wrote.

## Decided

Maintainer, 2026-12-25: **the site's own lines, with Crombolo's warnings and errors for that page and its posts,** and a
switch to show everything, Crombolo's information lines as well. Not chosen: the site's own lines alone.

Taken as defaults, not asked:

- **The switch** is *Show everything*, beside *All*, *Warnings* and *Errors*, off at first and remembered in that browser.
- **The newest two hundred lines,** each cut to a size. Crombolo's information lines have two hundred of their own, so they
  never push out the site's.
- **A line written in `after()` is listed** with the page or post that asked for it. One written by a background job is not.
- **A page's line is withheld by nothing but its size:** the log hides nothing by name, and a line is text the site's code wrote.
- **A post's line is withheld as the rest of its post is** (story `802`): one that repeats a password is not kept, and one that
  repeats a sensitive answer is withheld from someone who may not see it. Otherwise it would give what stands withheld beside it.

## Proposed

- **Each line** with its level, its time, and the component or the post that wrote it. Selecting one
  selects that component in the tree.
- A post's lines are kept with the post (story `802`), the page's with the report.
- What the site writes with `console` goes to the server's output alone today, not to the log's files or the log viewer.
  It goes there still: this only takes a copy, for the person whose preview it is.

## Design

Drawn and approved by the maintainer, 2026-12-24, with its words: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 52. A tab of story `800`'s panel.

## Acceptance criteria

- [ ] A line written by a component during a developer render is listed with its level and that
      component, and one written by an action with its post.
- [ ] Crombolo's warnings and errors for that page and its posts are listed, and its information lines only with *Show
      everything* on.
- [ ] A line written by another person's request, or by a background job, is not listed. One written in `after()` is, with
      what asked for it.
- [ ] With the tools off, `console` is untouched.
- [ ] Past the limit the oldest go, and the panel says how many.
- [ ] The log and the server's output hold the same lines they did before this story.
- [ ] **The command line:** `crombolo content inspect <page> --logs`, with `--everything` for Crombolo's information lines. `cli:spec` updated.
- [ ] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, a browser test, `docs/logging.md`, release notes.
