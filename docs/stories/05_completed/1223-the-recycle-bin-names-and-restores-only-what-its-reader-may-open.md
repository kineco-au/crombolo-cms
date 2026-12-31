# 1223 — The recycle bin names and restores only what its reader may open

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1154

## Story

As someone who runs a site where editors may open only part of the content, I want the recycle bin to tell each of them only of what they may open, so that a deleted page's name and place stay with the people it was for.

## Context

Found 2026-12-31 while `1154` was built, shown by a failing test before it was mended. With someone who starts at the top and may not open some deleted pages:

- `GET recycle-bin` of the remote protocol, and so `crombolo recycle-bin list`, with `--profile` and in the site's own folder, named those pages, the places they were in and the deleted items they use.
- `POST recycle-bin/{key}/restore` restored such a page by its key, for someone with the right to restore.
- A refused restore named what the item was deleted with.

The back office's list (`1154`) already left such items out and counted them.

## Implementation

- The list leaves out what its reader may not open and counts it: `hidden` in the route's answer, "1 item you may not open" from the command.
- In a place's path, a name the reader may not open is `…`; a used item is "An item you may not open".
- Restoring one the reader may not open answers 404, as if it weren't in the bin.
- Someone who may open everything, and the command line with nobody signed in, see what they saw.
- An older `crombolo` ignores the count, so it can say the bin is empty when all in it is hidden.

**Left to be settled:** the Management API's own restore route asks the right to restore and not whether the item may be opened (read, not run).

## Acceptance criteria

- [x] The list, by route and by command, leaves out and counts what its reader may not open: `tests/recycle-bin-told-cli.test.ts`, 4 tests that failed before, SQLite and Postgres.
- [x] A restore of such an item by its key is answered 404: the same file.
- [x] `crombolo recycle-bin list` says how many are hidden; `docs/cli/commands.md` and `clispec.json` have the field.
- [x] No operation is added, so the pairs and sequences of `938` are as they were.
- [x] The release notes have it under `### Security`.
