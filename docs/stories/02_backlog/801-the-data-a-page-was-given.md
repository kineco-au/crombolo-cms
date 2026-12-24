# 801 — The data a page was given

**Epic:** O — Building a site · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** 799, 800

## Story

As a developer, I want to see the values a template was given and where each came from, so that I do not write them into the template to find out.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

To see a page's values or a block's, a developer writes them into the template and takes them out
again. A missing dictionary item is an empty space on the page.

## Decisions

Open, with what is recommended, to be put to the maintainer when this is planned:

1. **A fuller stand-in for the visitor.** Story 443's stand-in has groups and no properties, on
   purpose. Recommended: left as it is.

## Proposed

- **The page:** each property with its alias, its value as the template reads it, the language it came
  from, and whether that was a fallback or a default.
- **What else the render read:** the language, the visitor (story 443's stand-in, or signed out), the
  site's settings, and each dictionary item, with those this language has no words for.
- **A block** selected in the tree shows its values the same way.
- Values are withheld as story `799` withholds props.

## Design

Drawn 2026-12-24, not yet approved: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 50.
It is approved by the maintainer before it is built. A tab of story `800`'s panel.

## Acceptance criteria

- [ ] The panel lists each property of the page with its alias, value, language and whether it fell
      back or was a default, and a selected block's the same.
- [ ] It lists the language, the visitor, the settings read and each dictionary item read, marking
      those with no words in this language.
- [ ] A property the person may not see in the back office is not shown here.
- [ ] **The command line:** `crombolo content inspect <page> --data`. `cli:spec` updated.
- [ ] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, a browser test, `docs/rendering.md`, release notes.
