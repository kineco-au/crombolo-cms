# 806 — A page's problems in one list

**Epic:** O — Building a site · **Priority:** could · **Size:** M · **Release:** to be decided
**Depends on:** 799, 800

## Story

As a developer, I want one list of what is wrong with a page's code, so that I do not look for a banner, a placeholder and an empty space in three places.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

Type errors are a banner in development alone, a missing component is a placeholder in the page
(story 184), and a missing dictionary item is an empty space.

## Decided

Maintainer, 2026-12-25: **problems with the code alone.** A picture with no alternative text or a heading out of order is for
a proposal of its own, shown to editors. Not chosen: both, with the code's alone failing a check; both failing it.

Taken as a default, not asked: **where types are not checked,** on a site that is not in development, the command says so, so
that a check in CI does not pass for want of looking. The panel lists the rest, as drawn.

## Proposed

- **One list for the page:** type errors in the files it used (in development, where they are
  checked), missing components and gaps, and dictionary items with no words in this language.
- Each names its component, and selecting it outlines the place.

## Design

Drawn and approved by the maintainer, 2026-12-24, with its words: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 55. A tab of story `800`'s panel.

## Acceptance criteria

- [ ] A type error in a file the page used, a missing component and a dictionary item with no words
      are each listed with their component, and selecting one outlines its place.
- [ ] A page with none says so.
- [ ] **The command line:** `crombolo content inspect <page> --problems` exits 1 where there are any,
      for a check in CI, and says when types were not checked. `cli:spec` updated.
- [ ] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, a browser test, `docs/rendering.md`, release notes.
