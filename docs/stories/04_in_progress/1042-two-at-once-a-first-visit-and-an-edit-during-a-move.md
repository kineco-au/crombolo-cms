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

- [x] A test shows each fault first, committed failing.
- [x] Any number of first requests at once to a new site are answered, on both databases, and every other use of `upsertKeyValue` is safe the same way.
- [x] A page or file saved while it is moved between workspaces is kept in one of them, or the move is refused with nothing changed.
- [x] A site’s own contract step names what it removes and runs, or is refused when it is read, saying why. The docs show one.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

All three hold. `tests/settings-at-once.test.ts` shows the first on `ensureKeyValue` and on every other writer of `key_value`: eleven of twelve at once failed on the unique key.
Two tests in `tests/workspace-copy.test.ts` save a page, a stylesheet and a page that comes along between a move's copy and its undo (the stop point `move:copied`): each edit was gone.
`tests/custom-tables-rules.test.ts` and `tests/custom-tables-site.test.ts` have the contract step, which stopped the start of a site.

- **Settings.** `packages/data/src/key-value.ts` has the two ways to write a row of `key_value`, each one statement: `putKeyValue` writes it whatever is there, and `putMissingKeyValue`
  only where nothing or an empty value is, so the first to make a secret or an id makes it for all. `upsertKeyValue` is gone, and the same update-then-insert in the URL options, environments,
  workflows, setup and commerce settings goes through the first.
- **A move.** `copyChange` reads how each item stands in the first workspace (`pageStands`, `fileStands`) before it copies them. The undo compares inside its own transaction and lock, and leaves an item that is no
  longer as it was. That is kept in both workspaces, listed in `kept` and `changedSince`, and said by the dialog and the command. It was chosen over refusing the move, as the copy is made by then.
- **A contract step in SQL** takes `removes`, the step or steps that added what it removes. `compileTables` refuses one that names nothing, a step that isn't there, one of the same release or a contract.
  The checksum is still of the statements alone, so `removes` can be added to a step already written.

Nothing joins the pairs and sequences of `938`: a move between workspaces is not one of its operations, and no operation is added.
