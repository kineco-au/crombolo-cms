# 804 — What a page cost to draw

**Epic:** O — Building a site · **Priority:** could · **Size:** M · **Release:** 0.112.0
**Depends on:** 799, 800

## Story

As a developer, I want to see which component and which lookup a page's time went on, so that I find a slow block without taking blocks out one by one.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

There is no profiler (`docs/diagnostics.md`, "Telemetry and profiling"). Story `799` times each
component. This adds the lookups each made, and a view of both.

## Decided

Nothing was left for the maintainer to choose, 2026-12-25. Taken as defaults, not asked:

- **Times that overlap** are each their own, from call to answer, with the line that says so, as drawn.

## Proposed

- **Each component's time,** slowest first, with the lookups it made (`site()` reads, named queries,
  searches), how long each took, and the render's total.
- **A component that waits** is timed from its call to its answer, with how much of that was lookups.

## Design

Drawn and approved by the maintainer, 2026-12-24, with its words: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 53. A tab of story `800`'s panel.

## Acceptance criteria

- [x] Each component is listed with its time and its lookups, slowest first, with the render's total.
- [x] A lookup is counted against the component that made it, in a render that waits on several.
- [x] A component drawn many times is one row with its count and its total.
- [x] **The command line:** `crombolo content inspect <page> --timing`. `cli:spec` updated.
- [x] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, `docs/diagnostics.md`, release notes.

## Implementation

- **Timed where it is handed over:** `site()` (`packages/render/src/site.ts`) answers the same services with each read timed
  (`developer-lookups.ts`), named queries among them, and `search()` times its one call. `timedLookup` (`developer-render.ts`) counts
  it against the drawing whose code is running, by the async scope story 799 has. An ordinary render checks the one number.
- **The report's part** is `timing` (`ReportTiming`, `packages/common/src/developer-report.ts`), by the number of the drawing that
  made each lookup: no migration. It crosses from a workspace's process with the rest. The 1,000 slowest are listed, all counted,
  their arguments to 100,000 characters.
- **Not the page's:** what the report reads (801, 805, 807) runs once the render is over or outside it, so it is not counted.
- **The panel:** `developer-tools-timing.js`, its rows and words in `developer-tools-timing-model.js`; `state.open(key, open)` is new.
- **The command:** `timing` in `PARTS`.
- **Choices:** a row is a component by its name and file, wherever on the page it was drawn. How much of its time went on lookups
  counts those at once once, and is never more than its time. Below 10 ms, times are to a tenth. What never answered is first,
  with no time. A page's `generateMetadata` has a row of its own.
- **Differs from the drawing:** the page's template, its layout and islands are listed too, as components with a time. The
  line on overlapping is shown only where the times do add up to more. `site().children('/news')` is not a call there is: a lookup
  reads as the site's code has it, `site().content.children('…')`, a query as `query news.latest(5)`.
- **Withheld:** an argument has no name, so all of a lookup's are withheld where its own name reads as a secret's.
- **Gaps:** not timed as lookups: `cart()`, `fetch`, an extension's functions, a product or collection read by `value()`, and the
  products fetched together before the page is drawn. A write through `site()` is not listed.
- **Seen in a browser,** 2026-12-25, on Harbourstone: the tab at the side, at the bottom and in its own window, a row opened with its
  lookups, a list opened, and the row selected outlined on the page. A named query was tried with a stand-in alone, in unit tests.
- **Unticked:** Postgres, which only CI runs.
