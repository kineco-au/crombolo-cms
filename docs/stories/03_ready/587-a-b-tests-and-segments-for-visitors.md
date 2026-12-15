# 587 — A/B tests and segments for visitors

**Epic:** E — Cross-cutting · **Priority:** could · **Size:** L
**Depends on:** 263

## Story

As a marketer, I want to show a variant of a page or a block to a share of visitors, or
to visitors who match a rule, and see which did better, so that I can test a change
before making it for everyone.

## Context

A gap against other systems, noted 2026-12-15 from general knowledge of them: Umbraco
sells it as Engage, and Optimizely, Storyblok and Builder.io offer it.

**What we have.** Values are stored per segment, and the back office and Delivery API
round-trip them, but no provider ships, so nothing chooses a segment: `roadmap.md` lists
it as a deliberate divergence. Signed-in members get personalised parts of a shared page
(stories `263` and `264`), fetched apart so the page stays cacheable.

**What it needs.**
- **Something that chooses a segment for a visitor:** a share of traffic for a test, or a
  rule (a campaign parameter, a country from the edge, a returning visitor).
- **Caching that survives it:** a page that varies must not become uncacheable. `263`'s
  way, the varying part fetched on its own, is the pattern.
- **A measure:** what counts as a result, and where it is counted.
- **Consent:** assigning and remembering a visitor needs a cookie, which many sites must
  ask for.

## Decisions

Open, to be asked one at a time before building:

1. **Whether to build it,** reversing the roadmap's divergence, or leave segments to an
   extension and give it the hook to choose one.
2. **Measuring:** counted by Crombolo, or handed to the analytics tool the site has
   (story `602` sets one up).
3. **What varies:** whole pages, blocks, or single properties.

## Acceptance criteria

- [ ] An editor makes a variant of a block or a page's values for a named segment, and
      previews the page as that segment.
- [ ] A test gives each segment a share of visitors, and a visitor keeps the one they
      were given; a rule gives a segment to visitors who match it.
- [ ] A page with a test is still served from cache: the shared part once, the varying
      part chosen per visitor.
- [ ] With no consent where the site requires it, a visitor gets the default and nothing
      is remembered.
- [ ] A test's results are shown, or sent to the site's analytics, per decision 2, and
      ending a test makes the chosen variant the page's own.
- [ ] The Delivery API answers for a segment the request names, as it answers a language.
- [ ] Every operation is a `crombolo` command too, here and with `--profile`, with
      `-o json`: `segments list|new|update|remove` for segments and their rules;
      `tests list|new|show|start|stop` for a test, its shares and its results;
      `tests end <test> --keep <segment>` makes a variant the page's own; `content show`
      and `content update` take `--segment`.
- [ ] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [ ] Unit tests on SQLite and Postgres; `docs/roadmap.md`'s divergence is updated.
