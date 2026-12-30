# 1099 — Every note of work cut short is in the journal

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.118.0
**Depends on:** 1097

## Story

As someone who runs a site, I want one list of everything a stopped server left to finish, so that I look in one place and each thing is finished as soon as the others are.

## Context

Part 5 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). Six pieces of work keep a note today that works, each in its own shape and finished at its own time:

| Work | Its note today | Finished | Story |
|---|---|---|---|
| Media files of a published change | `key_value` | As a server starts, and each minute | `960` |
| Files of deleted media | `key_value` | As a server starts | `961`, `952` |
| Redirects after a rename or a move | `key_value` | The next start of any server | `952` |
| An upload not yet saved | Beside the upload | As a server starts, and each hour | `963`, `952` |
| An import or a replace | A plan in the import's folder | The next start, or within a minute | `952` |
| The undo of an import | `key_value`, and a file in the import's folder | As a server starts, or by the same command | `1064` |

**Decided by the maintainer, 2026-12-30:**

1. A publish writes its files after it commits (`1098`), not a note committed before it.
2. The journal is a table of its own, not rows of `key_value`.
3. All of it is in 0.118.0, the six notes that work today included (`1099`).

Each moves onto the journal of `1097`. What a step needs that is too large for a row, or is on one server's disk, stays where it is and is named by the note: a held copy of a media file, an import's folder.

## Acceptance criteria

- [ ] Each of the six registers its steps with the journal and writes its note there, in the transaction of its work. A test fails where anything in `packages/` reads or writes one of the six by its old name, but for what finishes those of 0.117.0.
- [ ] Each is finished within a minute by a running server that has its files, and not only at the next start.
- [ ] A note written by 0.117.0 is finished after the upgrade, and a server of 0.117.0 beside one of 0.118.0 goes on writing and finishing its own, shown by the `beside` jobs.
- [ ] `crombolo health` lists all of it from the journal alone, with the restore's marker.
- [ ] The tests of `952`, `960`, `961`, `963` and `1064` pass, changed only where they name where a note is kept.
- [ ] `bun run test:stops` for five minutes on each database finds nothing.
- [ ] `docs/architecture.md` and `docs/operations.md` name the journal as the one place.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
