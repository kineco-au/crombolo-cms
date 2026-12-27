# 929 — A workspace keeps every language of a field that started to vary (0.116.0)

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** 907

## Story

As an editor working on a translated page in a workspace, I want the languages I don't touch to stay as they are, so that publishing takes no text off the site.

## Context

Found by the integration run of `873`'s walkthrough *A site in several languages*, 2026-12-27: publishing a German translation was refused, *'Title' must have
a value before publishing*.

Main keeps a field's shared value from before it varied by language, beside the languages' own. A save in a workspace took that old value for one the
person had cleared, and wrote an empty value for every language over it. From there the workspace read the field as empty in each language it had not
written itself. A required field stopped the publish; one that isn't would have been emptied on the site.

## Acceptance criteria

- [x] Tests show it first.
- [x] On a page whose field started to vary by language, changing one language, or another field, in a workspace leaves every other language as it was,
      there and once published. Emptying one language empties that one alone.
- [x] A workspace saved by an earlier release reads right without being saved again.
- [x] The walkthrough is followed to its end by the integration run, whatever keys the machine running it has.
- [x] No migration and no new command. SQLite and Postgres, docs, release notes, saying which releases did this and how to find a page it emptied.

## Implementation

`packages/data/src/repositories/documents.ts`. `#appendValues` no longer empties a value kept from the property's other language setting where the workspace
also reads one written as it varies now. `#workspaceView` passes over an empty one written so by an earlier release: where the workspace never wrote a value of that
setting, and Main's latest is of the other.

Tried on 0.115.0's own code: changing another field there emptied every language; changing one language kept the others, until `907`, which was never
released without this. Tests: `tests/page-starts-varying.test.ts`, on SQLite and Postgres.

The Google Analytics walkthrough failed in the same run because a site made by the test inherited the machine's own `GOOGLE_ANALYTICS_KEY`. A test's site is
no longer given any service's keys.
