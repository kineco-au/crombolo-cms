# 1046 — A server is never behind its own types

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want a save taken while a type is being saved, so that I’m not told that the site is out of date when it isn’t.

## Context

Found 2026-12-29 by a test that failed once in a run of 8,000: `tests/value-on-removed-field.test.ts`, a page made just after a type was saved.

A server that takes in its own site’s types moves the database to their version first, and its own version once it has the answer. A save between the two is refused with *This server is at schema 1.34.0 but the database is at 1.37.0; writes are refused until it is upgraded.* It is a few milliseconds, longer on Postgres. Pages were refused this way before; since `1001` so is saving a type.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A write that comes as the types go in is taken, for types saved in the back office, files saved on a development site, and an import of them.
- [ ] Where the types are refused, the server stays at the version it was.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
