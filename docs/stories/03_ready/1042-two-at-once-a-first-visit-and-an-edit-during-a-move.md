# 1042 — Two at once: a first visit, and an edit during a move

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As a developer, I want what happens at the same moment on my site to be right, so that nobody sees an error or loses an edit because somebody else was quick.

## Context

Found while `966`, `999` and `1001` were built, 2026-12-29. The first was seen; the other two are from reading and from its steps. Reproduce each first, and say so where one doesn’t hold.

- **Two first requests at once can answer 500:** `UNIQUE constraint failed: key_value.key`. Two first `GET /` sent together to a new site on SQLite show it (`upsertKeyValue` in `packages/data/src/migrations.ts`, about line 255).
- **An edit saved while a change is moved to another workspace is lost:** the move is a copy and then an undo, and what is saved between the two goes with the undo.
- **A site’s own SQL step with `kind: 'contract'` can never run.** The rules accept it, but it has no way to name the step it removes, so `crombolo upgrade` always stops with *Contract migration ... must name the expand migration it removes* (`packages/data/src/custom-tables/schema.ts`, about 560, and `MigrationPlan` in `migrations.ts`).

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Any number of first requests at once to a new site are answered, on both databases, and every other use of `upsertKeyValue` is safe the same way.
- [ ] A page or file saved while it is moved between workspaces is kept in one of them, or the move is refused with nothing changed.
- [ ] A site’s own contract step names what it removes and runs, or is refused when it is read, saying why. The docs show one.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
