# 801 — The data a page was given

**Epic:** O — Building a site · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** 799, 800

## Story

As a developer, I want to see the values a template was given and where each came from, so that I do not write them into the template to find out.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

To see a page's values or a block's, a developer writes them into the template and takes them out
again. A missing dictionary item is an empty space on the page.

## Decided

Nothing was left for the maintainer to choose, 2026-12-25. Taken as defaults, not asked:

- **The visitor's stand-in** (story 443) is left as it is, with groups and no properties.
- **Every property of the page is listed** to whoever may read the page: Crombolo has no right to read one property and not
  another. A value is withheld by its name alone, as story `799` has it, and reads *Withheld* as drawn.

## Proposed

- **The page:** each property with its alias, its value as the template reads it, the language it came
  from, and whether that was a fallback or a default.
- **What else the render read:** the language, the visitor (story 443's stand-in, or signed out), the
  site's settings, and each dictionary item, with those this language has no words for.
- **A block** selected in the tree shows its values the same way.
- Values are withheld as story `799` withholds props.

## Design

Drawn and approved by the maintainer, 2026-12-24, with its words: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 50. A tab of story `800`'s panel.

## Acceptance criteria

- [ ] The panel lists each property of the page with its alias, value, language and whether it fell
      back or was a default, and a selected block's the same.
- [ ] It lists the language, the visitor, the settings read and each dictionary item read, marking
      those with no words in this language.
- [ ] A page the person may not read shows nothing here, and a value under a name story `799` withholds reads *Withheld*.
- [ ] **The command line:** `crombolo content inspect <page> --data`. `cli:spec` updated.
- [ ] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, a browser test, `docs/rendering.md`, release notes.
