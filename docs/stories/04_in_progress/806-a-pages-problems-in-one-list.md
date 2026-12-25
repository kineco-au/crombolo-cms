# 806 — A page's problems in one list

**Epic:** O — Building a site · **Priority:** could · **Size:** M · **Release:** 0.112.0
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

- [x] A type error in a file the page used, a missing component and a dictionary item with no words
      are each listed with their component, and selecting one outlines its place.
- [x] A page with none says so.
- [ ] **The command line:** `crombolo content inspect <page> --problems` exits 1 where there are any,
      for a check in CI, and says when types were not checked. `cli:spec` updated.
- [x] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, a browser test, `docs/rendering.md`, release notes.

## Implementation

- **Each problem comes from the code that already finds it:** type errors from the type check live reload runs (`checkTypes`,
  `createTypeWatch`); a missing component from the render's own placeholder (story 184) and the `noTemplate` answer; a gap from `<Gap>` as it
  draws; a dictionary item from the render's own look-up. `packages/server/src/report-problems.ts` puts them together as
  `DeveloperReport.problems` (`packages/common/src/report-problems.ts`), for the panel and the command alike. No migration.
- **The preview does not wait for types.** A report made during a check says `checking`, is put right when the check ends, and the panel reads
  it again until then. The command waits.
- **Whether types were checked** is `checked`, `checking`, `unchecked` or `off`. A file that does not parse, a compiler that stopped, live reload
  turned off, and a workspace that changed the code all count as unchecked.
- **The panel:** `developer-tools-problems.js` and `developer-tools-problems-model.js`.
- **Differs from the criterion: the command exits 20,** not 1: `problems_found`, as `components check` and `types check` do. 1 is the command line's own
  internal error.
- **Choices:** a gap counts as a problem, under *Missing components*. An item another language stands in for is not listed. A template that throws
  counts. An error in a file no component is in is listed by the nearest component that imports it.
- **Types not checked does not fail the command:** it is said in words and in `problems.types.state`.
- **Gaps:** an error in a type's definition, or in a file nothing drawn imports, is not listed. Types in a workspace that changed the code are never
  checked.
- **Seen in a browser,** 2026-12-25, on the Harbourstone site: no problems, types being checked, a type error, a block with no component and an item
  with no words, each outlined, at the side and at the bottom.
- **Unticked:** the command line, for its exit code; Postgres, and `tests/browser/developer-problems.browser.ts`, run in CI.
