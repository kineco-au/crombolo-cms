# 804 — What a page cost to draw

**Epic:** O — Building a site · **Priority:** could · **Size:** M · **Release:** to be decided
**Depends on:** 799, 800

## Story

As a developer, I want to see which component and which lookup a page's time went on, so that I find a slow block without taking blocks out one by one.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

There is no profiler (`docs/diagnostics.md`, "Telemetry and profiling"). Story `799` times each
component. This adds the lookups each made, and a view of both.

## Decisions

Open, with what is recommended, to be put to the maintainer when this is planned:

1. **What is said of times that overlap.** A render that waits on several things at once gives times
   that do not add up to the total. Recommended: each is its own time from call to answer, and the
   view says so in a line.

## Proposed

- **Each component's time,** slowest first, with the lookups it made (`site()` reads, named queries,
  searches), how long each took, and the render's total.
- **A component that waits** is timed from its call to its answer, with how much of that was lookups.

## Design

Drawn 2026-12-24, not yet approved: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 53.
It is approved by the maintainer before it is built. A tab of story `800`'s panel.

## Acceptance criteria

- [ ] Each component is listed with its time and its lookups, slowest first, with the render's total.
- [ ] A lookup is counted against the component that made it, in a render that waits on several.
- [ ] A component drawn many times is one row with its count and its total.
- [ ] **The command line:** `crombolo content inspect <page> --timing`. `cli:spec` updated.
- [ ] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, `docs/diagnostics.md`, release notes.
