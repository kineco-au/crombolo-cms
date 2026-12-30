# 1140 — An undo of an import keeps what it was told to keep: a media file, and words changed before it finished

**Epic:** K — Moving content · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who undoes an import and answers *keep*, I want what I kept to stay whole.

## Context

Found on 2026-12-30 by a review of what 0.117.0 changed. Not tried: read from the code. Two faults beside story 985.

- `crombolo site revert <run> --resolve <media key>=skip` keeps the item's fields and puts the old file back under it (`revertMedia`, `packages/server/src/bundle-media-files.ts`, is called without the answers). Bytes put under that key since are replaced without a question. So in 0.116.0.
- An undo with nothing to ask commits its content and the server stops; somebody edits the dictionary from another server; the first starts again and puts the old dictionary over the edit, because the answer was noted at the start (`packages/server/src/revert-import.ts`). New with stories 985 and 1064; the window is short.

## Plan

**In the code today** (read and not run)

- `sectionsAfter` calls `revertMedia` with no answers, and it puts back every file under the run's `media/`. Nothing compares the bytes there now.
- The note of an undo keeps only whether words changed since are kept (`keepWords`). Where nothing was asked it says no, so `filesAndWordsBack` puts the old dictionary over whatever was written before the undo was taken up again. An answer of *discard* covers words written after it, too.

**What is changed, in order**

1. **Media.** The run records which item each file belongs to and the hash of what it put there. `revertMedia` leaves the files of an item answered `skip`. For a run from before the upgrade these are the files the item names now (`blobKeysNamed`).
2. **Bytes changed since** are asked about with the item: `"Harbour" has another file since the import; reverting puts the earlier one back` (`media-file-changed-since`), answered by `--resolve <media key>=skip` or `=discard`, as its fields are. A run from before the upgrade can't tell, and puts its file back as now.
3. **Words.** `revertImport` keeps the dictionary as it was when it asked, in the import's folder. When the undo goes on, what differs from that was changed since nobody was asked, whatever was answered. The same goes for the files of `1139`, by their hashes.

**Decided by the maintainer, 2026-12-30:** words, or a file (`1139`), changed between the question and the finish stay as they are, and the undo names them in its result. A server that starts has nobody to ask.

**Tests,** failing first: `tests/undo-keeps-media.test.ts`, on a local store and through the store's own interface; `tests/undo-keeps-words-cli.test.ts` and the stop points of `1064` for the second. Both databases.

**What may break.** A note written by 0.117.0 has no kept dictionary: it finishes as it does now. Two servers: the folder is on the one that began, as today.

**Goes after** `1139`, best by the same builder, and before `1099`, which moves the note into the journal.

**Size:** S.

## Acceptance criteria

- [ ] An undo stopped partway and gone on with keeps a word or a file changed since its questions were answered, whatever the answer was, and its result names each.
- [ ] A test shows each first, on SQLite and Postgres.
- [ ] A media item answered `skip` keeps its file as well as its fields, and bytes changed since are asked about.
- [ ] An undo taken up again asks about the dictionary as it is then, not as it was when the undo began.
- [ ] No new `crombolo` command, and no operation added.
- [ ] Release notes.
