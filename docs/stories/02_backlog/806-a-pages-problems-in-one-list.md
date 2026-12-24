# 806 — A page's problems in one list

**Epic:** O — Building a site · **Priority:** could · **Size:** M · **Release:** to be decided
**Depends on:** 799, 800

## Story

As a developer, I want one list of what is wrong with a page's code, so that I do not look for a banner, a placeholder and an empty space in three places.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

Type errors are a banner in development alone, a missing component is a placeholder in the page
(story 184), and a missing dictionary item is an empty space.

## Decisions

Open, with what is recommended, to be put to the maintainer when this is planned:

1. **Problems with the content.** A picture with no alternative text and a heading out of order are
   mostly the editor's, who is not shown this panel. Recommended: left out here, for a proposal of
   their own (the proposal's open decision 10).

## Proposed

- **One list for the page:** type errors in the files it used (in development, where they are
  checked), missing components and gaps, and dictionary items with no words in this language.
- Each names its component, and selecting it outlines the place.

## Design

Drawn 2026-12-24, not yet approved: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 55.
It is approved by the maintainer before it is built. A tab of story `800`'s panel.

## Acceptance criteria

- [ ] A type error in a file the page used, a missing component and a dictionary item with no words
      are each listed with their component, and selecting one outlines its place.
- [ ] A page with none says so.
- [ ] **The command line:** `crombolo content inspect <page> --problems` exits 1 where there are any,
      for a check in CI. `cli:spec` updated.
- [ ] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, a browser test, `docs/rendering.md`, release notes.
