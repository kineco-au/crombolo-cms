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

Shown by failing tests the same day, and mended with it:

- The back office's own routes restored and deleted for good an item its reader may not open, by its key, for a page, a media item, a Library item and a Library folder. Both now answer as for a key that isn't there. The check is in the operations (`closedInBin`), so whatever restores or deletes from the bin for a person has it.
- The older tree routes of the bin (`root`, `children`, `siblings`, and `original-parent` for a page) named every deleted item. They leave out what the reader may not open, and count only the rest.
- `crombolo recycle-bin empty` named media and Library items its reader may not open in its plan, and `POST recycle-bin/empty` deleted any key it was sent, one its own plan said would stay among them. The plan names none of them and counts them as staying, and the route passes over them.

What is inside an item isn't asked when it is restored: what is in it comes along, and the back office's list says how many of those there are. Deleting one asked nothing of what is inside it either, which `1250` puts right: a page goes only where every page below it is the person's to open and delete.

**Decided by the maintainer, 2026-12-31:** *Empty* deletes what its reader may open and leaves the rest, in the back office as from the command line, and says how many stay. Its question counts only what goes. It deleted everything of its kind before.

- The operations' `emptyBin` takes only what the person may open (`openInBin`) and answers how many stay, for pages, media and the Library. Its answer says "2 items you may not open stay".
- The dialog has the count of what goes, and "2 you can’t open · Stay" where there are any. *Empty* isn't there for somebody who may open nothing in the bin.

## Acceptance criteria

- [x] The list, by route and by command, leaves out and counts what its reader may not open: `tests/recycle-bin-told-cli.test.ts`, 4 tests that failed before, SQLite and Postgres.
- [x] A restore of such an item by its key is answered 404: the same file.
- [x] Restore and delete from the bin by the back office's routes, the tree routes, and the plan and route of `recycle-bin empty`: `tests/recycle-bin-closed.test.ts`, each failing first, SQLite and Postgres.
- [x] *Empty* leaves what its reader may not open, for pages, media and the Library, and its question counts only what goes: `tests/recycle-bin-closed.test.ts`, failing first, SQLite and Postgres, and `tests/recycle-bin-list-model.test.ts`.
- [x] `crombolo recycle-bin list` says how many are hidden; `docs/cli/commands.md` and `clispec.json` have the field.
- [x] No operation is added, so the pairs and sequences of `938` are as they were.
- [x] The release notes have it under `### Security`.
