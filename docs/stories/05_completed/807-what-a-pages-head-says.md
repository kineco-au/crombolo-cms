# 807 — What a page's head says

**Epic:** O — Building a site · **Priority:** could · **Size:** S · **Release:** 0.112.0
**Depends on:** 799, 800

## Story

As a developer, I want to see what a page tells search engines and sharing sites, so that I find a missing description or a wrong address before it is live.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

Added on review, 2026-12-24 (the proposal's open decision 13). A page's title, description and
sharing tags are in its head, where a preview does not show them.

## Decided

Nothing was left for the maintainer to choose, 2026-12-25. Taken as defaults, not asked:

- **What is called missing:** no title, no description, no canonical address, a language of the page with no link to it, and
  structured data that does not parse. Nothing is judged for its length or its words.

## Proposed

- **What the head holds:** the title, description, canonical address, the addresses of its other
  languages, sharing tags and structured data, each with the component that wrote it.
- **What is missing** is listed first.

## Design

Drawn and approved by the maintainer, 2026-12-24, with its words: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 56. A tab of story `800`'s panel.

## Acceptance criteria

- [x] The panel lists the title, description, canonical address, other languages' addresses, sharing
      tags and structured data, each with the component that wrote it, and what is missing first.
- [x] Structured data that does not parse is named with where it stops.
- [x] **The command line:** `crombolo content inspect <page> --head`. `cli:spec` updated.
- [x] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, `docs/rendering.md`, release notes.

## Implementation

- **Read from the page as drawn** (`packages/server/src/report-head.ts`, `readHead`) by Bun's own `HTMLRewriter`, which the server
  already uses: no new dependency. The components' comments are read in the same pass, so each tag has the number of the drawing
  nearest round it. `keepReport` adds it as `DeveloperReport.head` (`packages/common/src/report-head.ts`), for the panel and the
  command alike, in Main and in a workspace. No migration, and nothing is read for any other render.
- **The head ends where a browser ends it:** at the first element or text no head may hold, not at `</head>`.
- **Where structured data stops** is worked out by `packages/server/src/json-stop.ts`, as Bun's `JSON.parse` does not say. The panel gives
  the line, as drawn; the report and the command give the column too.
- **A page's languages** are `<SeoHead>`'s own, now `languageVersions` in `packages/render/src/seo.ts`, which both call.
- **The panel:** `developer-tools-head.js` and `developer-tools-head-model.js`. A component's name opens its file in the back office's editor.
- **Choices:** an empty title, description or address is missing and not listed. Every language with an address needs its link, the page's
  own among them. Structured data that does not parse is listed under *Missing* alone.
- **Gaps:** structured data in the body is not listed. What middleware does to the page afterwards is not seen. A few named entities are
  decoded (`&amp;`, `&quot;` and the like) and any number; another, such as `&mdash;`, is shown as written. A page that threw has no head, and
  *Head* says what threw.
- **Seen in a browser,** 2026-12-25, on two real sites: the tab at the side and at the bottom, what is missing, a language with no link,
  structured data that does not parse, and `<SeoHead>` with nothing missing.
- **Unticked:** Postgres, and `tests/browser/developer-head.browser.ts`, run in CI.
