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

- [ ] A test shows each fault first, committed failing.
- [ ] Applying or importing a file whose block says no languages, onto a block that has text in more than one here, asks first, naming the block and the languages, in the check, `site apply`, `content import` and a staged import. Accepted, it does as the file says; with nothing accepted, nothing is written.
- [ ] A file written by 0.117.0 asks nothing more than it does now.
- [ ] `content show` and its diff say a segment’s value and the environment of each value.
- [ ] A group’s blueprint folder arrives as its other places do since `987`, and a file that can’t say it says so.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
