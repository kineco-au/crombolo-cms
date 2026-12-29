# 1046 — A server is never behind its own types

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want a save taken while a type is being saved, so that I’m not told that the site is out of date when it isn’t.

## Context

Found 2026-12-29 by a test that failed once in a run of 8,000: `tests/value-on-removed-field.test.ts`, a page made just after a type was saved.

A server that takes in its own site’s types moves the database to their version first, and its own version once it has the answer. A save between the two is refused with *This server is at schema 1.34.0 but the database is at 1.37.0; writes are refused until it is upgraded.* It is a few milliseconds, longer on Postgres. Pages were refused this way before; since `1001` so is saving a type.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A write that comes as the types go in is taken, for types saved in the back office, files saved on a development site, and an import of them.
- [x] Where the types are refused, the server stays at the version it was.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

`syncSchemaDirectory` takes the server's own state (`node.state`) and moves it on to the version of the files before the database is, as saving a type in the back office already did. It goes back where the types aren't applied. The watcher of a development site and `importSchema` pass it, in place of setting it afterwards.

`tests/own-types-noted.test.ts` asks whether a write may go ahead the moment the types' lock is let go, for an import, and that a refused sync leaves the version alone. Files saved go through the same function; `tests/definition-order.test.ts` covers that way, and had been going round the server. Run on SQLite (159 files round it) and Postgres.

**The same fault in `tests/value-on-removed-field.test.ts`,** 2026-12-29. “A page, the field moved from its composition changed there …” had failed once on Postgres with “This server is at schema 1.4.0+0 but the database is at 1.8.0+0”. It was the server at fault, not the test: the watcher took the types in, and a save sent before it had answered was refused. Its eight tests were run 20 times on Postgres without this story’s change, and 7 of 160 failed, all with that message; with it, 25 times, and all 200 passed. Nothing in the test was changed.

**An undo had a fault of the same kind,** 2026-12-29. `tests/types-of-binned-items.test.ts`, “undoing what binned it is refused until the type is back”, failed once on Postgres with that message, this story's change in. An undo reads the database's version as it begins and works on that copy of it, so types taken in before its first write left it behind, and it was refused. `heldSchemaState` (`packages/data/src/schema-state.ts`) now holds the version until the undo is through: a type saved meanwhile waits for it. “an undo is taken though the types move on while it runs” in `tests/own-types-noted.test.ts` moves them on in just that place, and failed on Postgres before. SQLite has one write at a time, so it can't happen there.
