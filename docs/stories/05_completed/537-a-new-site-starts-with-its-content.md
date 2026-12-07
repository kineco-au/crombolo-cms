# 537 — A new site starts with its content

**Epic:** Q — A site from the command line · **Priority:** must · **Size:** S
**Depends on:** —

## Story

As someone following the README, I want a plain `crombolo start` to bring up a site made
from a template with its pages, so that I do not need to know about `--bundle . --publish`
to see the site I made.

## Context

A template's pages are its content files under `content/`. Only `start --bundle .`
applied them, and `--publish` published them, so a plain `crombolo start` served an empty
site. The flag stays opt-in for later starts: applying the files again is three-way, and
a conflict between the files and the back office stops the boot, which a site edited in
the back office must not meet without asking for it.

## Decisions (2026-12-07)

- **Automatic for a new site only.** A start without `--bundle` applies the site's content
  files, published, when the site has content files, no pages and no import run. Any page
  or import run means the site has content of its own, which only `--bundle .` changes.

## Acceptance criteria

- [x] A plain `crombolo start` of a site just made from a template applies its content
      files and publishes them.
- [x] A later plain start applies nothing, even when the files have changed.
- [x] `start --bundle .` behaves as before.
- [x] The README's getting started ends with a plain `crombolo start`.
- [x] Covered by a CLI test, and end to end by story 536's walkthrough.

## Implementation (2026-12-07)

- `serveSite` takes `seedIfNew` (`packages/cli/src/support/serve.ts`); `start` sets it
  when no `--bundle` is given. `isNewSite`: content files, no import run, no page at the
  root. Then the files are applied with `seed` and `publish`.
- `init`'s next steps are `crombolo install` and `crombolo start`.
- Tests: `tests/cli-first-start.test.ts`; end to end in story 536's walkthrough.
