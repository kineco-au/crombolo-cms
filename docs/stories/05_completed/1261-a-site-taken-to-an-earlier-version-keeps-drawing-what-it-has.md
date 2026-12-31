# 1261 — A site taken to an earlier version keeps drawing what it has

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who hosts a site, I want what the site keeps to stay live when it is replaced by one at an earlier schema version, and what is brought back to be live at once, so that visitors lose nothing.

## Context

Reported 2026-12-31 by people who host Crombolo, on 0.117.1. A site at 1.2.0 was replaced whole by one at 1.0.0 that lacked a type. The type was made again under the same id, and wasn't offered at the root until the site's version passed 1.2.0.

A type and a field are marked with the schema state that brought them (`since_state_id`), and wait on a server whose version is below that state's (`packages/data/src/pending.ts`). A replace takes the package's schema whatever its version (story 424), so the site goes to a lower version and the marker stays above it. Nothing moved it.

What a site at 1.2.0 lost, replaced by a package at 1.0.0 **with the same types and content**, once it was started again. The same on 0.117.1 and on land-118:

| | At 1.2.0 | After |
| --- | --- | --- |
| a page's field that 1.2.0 added | drawn | empty |
| a page of a type that 1.2.0 added | drawn | answers 200, every field empty |
| a Library item's field, and a media item's | there | gone |
| a block's field, in a page | drawn | drawn |
| the type, offered at the root | yes | no |
| a required field | required | not required |

The values were kept, the import reported nothing, and the back office only named the field "extra (goes live in 1.2.0)". A deployment at 1.2.0 or above put it right; one at 1.1.9 didn't.

**What an operator can do on 0.117.1**, tried by the people who reported it, on SQLite: raise `version` in the package's `schema/schema.ts` before it is exported, past every version the receiving site has ever been at (all of its `schema_state`, not the newest row alone). They export from a copy of the `schema/` folder. A site exported at 1.1.0 lost the field; at 1.3.0 it was drawn, and again after a second replace. `schema.ts` can't be changed inside a finished package, which is then refused as damaged. Where a site has lost it already, deploying its own files at such a version brings everything back.

**Members** were not affected but for a required field: their answers are shown and changed everywhere tried, as nothing that reads a member asks what is waiting.

## Plan

1. A test of the table, failing, with what is brought back, a site that already holds such markers, two servers of two releases, and what a check makes early.
2. As a sync at the site's current state ends, and as one with nothing new does, each marker on an earlier state that the site was at, and that has a higher version than it now has, moves to the state it is at. One on a prepared state stays, and so does `since` in a file.

No command, no operation and no migration is added: it is part of a sync.

## Not decided

**Whether going to a lower version is refused or said.** Nothing says it today but `site replace`'s own check (`ReplaceSchema`, `from` and `to`). The options:

- **A. Said in the import's answer and its dry run:** "This site's definitions go from 1.2.0 to 1.0.0." With the markers moved nothing is lost by it, and a deployment of the site's own older files is told apart by anyone who reads it.
- **B. Refused unless asked for**, with an option. It stops a copy pulled from a site that is behind, which is an ordinary thing to do.
- **C. The site takes the package's types and keeps its own higher version.** Its files would then say another version than the package's.

A is recommended.

**What the Management API says of a member's field that waits:** "editable now, not required or rendered until then". Members' fields are shown all the same, so for them "or rendered" is untrue. Either the words change for a member type, or members' fields wait as others do.

## Acceptance criteria

- [x] A site replaced by one at an earlier version draws, offers and requires all it keeps, before it is started again and after.
- [x] A site can be replaced by one at a lower version again, twice running, and after a release between, with nothing lost.
- [x] What the replace or an import's undo took away, and is brought back at a version below the old one, is live at once.
- [x] A site that an earlier release left with such markers is put right when it next starts, with nothing to do.
- [x] Two servers starting at once do it once, with no error.
- [x] `since` in a file still holds a field back, and so does a state that `upgrade check --fix` prepared.
- [x] While two releases run on one database, the older server doesn't draw what the newer added, whichever starts first.
- [x] Tried by a push that replaces, a pull and an undo.
- [x] On SQLite and Postgres, with a release note that says what an operator can do before the upgrade.

## Implementation

- **`packages/data/src/overtaken-states.ts`.** `overtakenBy` says which of a site's states it has gone back from: those it was at (`current`, not only `prepared`), before the one it is at, with a higher version. `moveOvertakenMarkers` marks the types and fields they brought, removed ones too, with the state the site is at, and tells every server to read its content again where it moved any.
- **`packages/schema/src/sync.ts`** calls it as a sync at the current state ends, in its transaction, and in `bringInStep`, which is where a sync with nothing new ends. So a site that already has such markers is mended at its next start, under the lock two servers starting at once share.
- `pendingUntil` is as it was.
- **On 0.117.1** the mend is the new file, one line in `store.ts` and three in `sync.ts`. Both files differ between the two releases, elsewhere.

**The tests.** `tests/taken-to-an-earlier-version.test.ts`: all eight that need a site failed before. One in `tests/remote-cli.test.ts` for a pull and a push of a whole site, written with the mend, where the pushed-to site's marker is set by hand.

**Not covered.** A site that doesn't sync its files as it starts (`CROMBOLO_SYNC_SCHEMA_AT_BOOT=false`) is mended by its next `crombolo types sync` or upgrade. The pairs of `938` have no operation that replaces a site, so none was added.
