# 1128 — A dry run of a media import isn’t refused over a folder it hasn’t made

**Epic:** K — Moving content · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1074

## Story

As a developer, I want `media import --dry-run` to say what the import would do, so that I'm not told something changed when nothing did.

## Context

Found on 2026-12-30 by a review of `1074` before it merged. Not tried: read from the code.

Two media types take `.jpg`, one allowed only at the top and the other only in folders. A dry run of a directory with `a.jpg` and `sub/b.jpg` refuses the second with “was changed or removed while the import ran”. In a dry run the folder isn't made, so both files have the same parent, and what `lastingMediaTypes` remembers (`packages/server/src/media-transfer.ts`) is kept by parent and extension alone. A real import is not affected.

## Plan

**In the code today.** It is as said. `lastingMediaTypes` (`packages/server/src/media-transfer.ts`) remembers a type by parent and extension. In a dry run a file in a folder not made yet has the parent of that folder, or none, with `below: true`, which it doesn't look at. The type itself is chosen rightly: `allowedIn` does look at `below`.

**What is changed.** `below` joins what the type is remembered by. Every folder an import makes is of one type, so files in any two of them are asked the same question, and need no path of their own.

**Tests,** failing first, in `tests/media-import-types-saved.test.ts`: two types for `.jpg`, one allowed at the top and one in folders, and a directory with `a.jpg`, `sub/b.jpg` and `sub/deep/c.jpg`. The dry run names the type a real import then gives each. The same under an existing folder, in a workspace, and on a hosted site, whose dry run goes through the same function. A type changed while an import runs is still refused, by name. SQLite and Postgres.

**What may break.** Nothing kept or sent is changed.

**Shares** nothing. It can go at any time.

**Size:** S, and among the smallest.

## Acceptance criteria

- [x] A test shows it first.
- [x] A dry run says for each file the type a real import gives it, also for files in folders the import would make.
- [x] A type really changed or removed while an import runs is still refused, naming it.
- [x] No new `crombolo` command: it mends one there is. No operation added, so nothing joins the pairs and sequences of `938`.
- [x] Release notes.

## Implementation

**What failed first** (`tests/media-import-types-saved.test.ts`), in this folder and on a hosted site: a dry run was refused at the first file in a folder it would make, “plans/b.plan was not imported. The media type "Site plan", which others like it were made as, was changed or removed while the import ran.”

`below` joins what `lastingMediaTypes` remembers a type by, as planned. Both kinds of import use it: the server's own for this folder, the command's for a hosted one. The tests have a type for the top and one for folders, for one kind of file, and compare what a dry run says of each file with what the import then makes: at the top, under a folder there already, and in a workspace. That a type changed meanwhile is refused by name was tested already, and still is.

No migration, command, setting or operation, so nothing joins the pairs and sequences of `938`.
