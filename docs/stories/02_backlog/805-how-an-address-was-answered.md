# 805 — How an address was answered

**Epic:** O — Building a site · **Priority:** could · **Size:** S · **Release:** to be decided
**Depends on:** 799, 800

## Story

As a developer, I want to see how a page's address was matched and what a visitor would be sent, so that I can tell why a page got the template, the redirect or the caching it did.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

The page's Info tab says what makes it each member's own (story 264), and a redirect made by the
page's code gives a notice (story 206). Nothing puts the whole answer in one place.

## Decisions

Open, with what is recommended, to be put to the maintainer when this is planned:

1. **None open.** What is listed is what the server already knows.

## Proposed

- **How it was answered:** the domain and language it matched, the page, the template chosen for its
  type, the middleware that ran in order, and a redirect where the page's code made one.
- **What a visitor would be sent:** whether copies are shared and for how long, and which files make
  the page each member's own.

## Design

Drawn 2026-12-24, not yet approved: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 54.
It is approved by the maintainer before it is built. A tab of story `800`'s panel.

## Acceptance criteria

- [ ] The panel names the domain, language, page, template and each middleware in order, and a
      redirect the page's code made.
- [ ] It says whether a visitor's copy is shared and for how long, and which files make it their own,
      as the page's Info tab does.
- [ ] **The command line:** `crombolo content inspect <page> --route`. `cli:spec` updated.
- [ ] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, `docs/rendering.md`, release notes.
