# 1038 — A content file from before takes no language of a block away unsaid

**Epic:** K — Moving content · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As a developer applying content files I exported a while ago, I want to be asked before they take text away, so that an old file doesn’t cost a site its translations.

## Context

Found while `983`, `986` and `987` were built, 2026-12-29. The first follows from `983`: its release note tells people to export again, and nothing stops them applying the old file. The other two are from reading alone: reproduce each first, and say so where one doesn’t hold.

- **An old file’s blocks:** before `983` a content file held one language of a block whose list all languages share. Applied, it takes the others away. Such a block has no `languages` in the file.
- **`crombolo content show` and its diff leave out a value for a segment,** and don’t say which environment a value is for (`packages/server/src/undo.ts`, about line 91).
- **A user group that starts in one blueprint folder** arrives with all or none: a users file says only all or not (`packages/transfer/src/people-apply.ts`, about line 979).

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Applying or importing a file whose block says no languages, onto a block that has text in more than one here, asks first, naming the block and the languages, in the check, `site apply`, `content import` and a staged import. Accepted, it does as the file says; with nothing accepted, nothing is written.
- [x] A file written by 0.117.0 asks nothing more than it does now.
- [x] `content show` and its diff say a segment’s value and the environment of each value.
- [x] A group’s blueprint folder arrives as its other places do since `987`, and a file that can’t say it says so.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

Tests: `tests/content-files-from-before.test.ts`, and "one folder of the blueprints" in `tests/bundle-user-groups.test.ts`, on SQLite and Postgres. The behaviour is in [bundles](../../bundles.md), "Values", and [content transfer](../../content-transfer.md), "Three ways: what the last import applied".

What the tests showed, failing first: all three held. An old file took the English text of a block away straight to Main and staged, with nothing asked. `content show` left out the segment's value, and gave two values of one field with no environment. The blueprint folder didn't arrive.

- **What is asked.** `blockLanguagesLost` (`packages/core/src/block-exposure.ts`) finds a block here with text in several languages for a field that the file gives one text for, with no language. `checkBundle` then asks, as `local-edit`, so the back office, `--resolve`, a staged import and kept answers take it as any other.
- **Only of content files,** told by the bundle's `createdBy`: a site's export has always held each language. An extension's own pages are left alone, as they follow their package.
- **A replace never meets it.** It takes only a whole-site file, which content files don't make.
- **What a file of 0.117.0 can still ask.** One whose block truly holds a single text for no language, applied onto one with text in several, takes text away too, so it asks. Written from the site it is applied to, a file asks nothing.
- **What isn't asked.** An old file doesn't say where a block shows, or hold a segment's value, and one of 0.117.0 with nothing to say looks the same.
- **`shownFor`** (`packages/server/src/undo.ts`) says the segment and environment of a value, for pages, Library items and members, and a version's differences are told apart by them.
- **`blueprintStartNodeKey`** travels in a users file, planned with the other places a group starts from.
- **No migration.**
