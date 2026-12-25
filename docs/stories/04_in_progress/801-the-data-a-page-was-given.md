# 801 — The data a page was given

**Epic:** O — Building a site · **Priority:** should · **Size:** M · **Release:** 0.112.0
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

- [x] The panel lists each property of the page with its alias, value, language and whether it fell
      back or was a default, and a selected block's the same.
- [x] It lists the language, the visitor, the settings read and each dictionary item read, marking
      those with no words in this language.
- [x] A page the person may not read shows nothing here, and a value under a name story `799` withholds reads *Withheld*.
- [x] **The command line:** `crombolo content inspect <page> --data`. `cli:spec` updated.
- [x] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, a browser test, `docs/rendering.md`, release notes.

## Implementation

- **What is read** is kept by `DrawnReads` (`packages/render/src/developer-reads.ts`), one to a developer render. The page's own
  `#resolve` (`model.ts`) and `translate` (`published-cache.ts`) tell it where a value came from as they resolve it. An ordinary
  render checks the one number story 799 has it check, and keeps nothing.
- **Written** by `drawnData` (`packages/render/src/developer-report.ts`) once the page is drawn, outside its time, to a size of its
  own (200,000 characters) with story 799's limits on each value. `keepReport` adds the type's properties that hold nothing.
- **The report's part** is `data` (`ReportData`, `packages/common/src/developer-report.ts`): no migration.
- **The panel:** `developer-tools-data.js`, its words and rows in `developer-tools-data-model.js`.
- **The command:** `data` in `PARTS`. It prints every block drawn, as there is no tree to select one in.
- **Choices:** a property read more than once is as the first read that gave something. An alias its type does not have is not
  listed. Settings are named and their values not shown, as drawn. A dictionary item under a withheld name (`form.password`)
  reads *Withheld* too. One that fell back shows the other language's words and *No words in …*.
- **Not on the drawing:** *Settings* over a block's settings, *Fallback from* a page's name for a value of a page above, *Nothing* for
  a property that holds nothing, and *Member* for one in no group. A list of blocks shows each one's values.
- **Languages** are named in English from their code, not by the name the site gives them.
- **Gaps:** what an extension's component reads in its own process, `settings.properties` read directly, and a Library element's
  fallback are not marked. A block of another page, or of the settings page, says its own language alone.
- **Seen in a browser,** 2026-12-25, on Harbourstone and the demo site in Spanish: the page's values with a fallback and a default,
  the dictionary, a block, a list of blocks, a member's groups, and the panel at the side and the bottom. *Withheld* and a page they
  may not read have unit tests alone. `tests/browser/developer-data.browser.ts` has not run: it, and Postgres, are for CI.
