# 807 — What a page's head says

**Epic:** O — Building a site · **Priority:** could · **Size:** S · **Release:** to be decided
**Depends on:** 799, 800

## Story

As a developer, I want to see what a page tells search engines and sharing sites, so that I find a missing description or a wrong address before it is live.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

Added on review, 2026-12-24 (the proposal's open decision 13). A page's title, description and
sharing tags are in its head, where a preview does not show them.

## Decisions

Open, with what is recommended, to be put to the maintainer when this is planned:

1. **What is called missing.** Recommended: no title, no description, no canonical address, a
   language of the page with no link to it, and structured data that does not parse. Nothing is
   judged for length or wording.

## Proposed

- **What the head holds:** the title, description, canonical address, the addresses of its other
  languages, sharing tags and structured data, each with the component that wrote it.
- **What is missing** is listed first.

## Design

Drawn 2026-12-24, not yet approved: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 56.
It is approved by the maintainer before it is built. A tab of story `800`'s panel.

## Acceptance criteria

- [ ] The panel lists the title, description, canonical address, other languages' addresses, sharing
      tags and structured data, each with the component that wrote it, and what is missing first.
- [ ] Structured data that does not parse is named with where it stops.
- [ ] **The command line:** `crombolo content inspect <page> --head`. `cli:spec` updated.
- [ ] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, `docs/rendering.md`, release notes.
