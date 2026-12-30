# 1140 — An undo of an import keeps what it was told to keep: a media file, and words changed before it finished

**Epic:** K — Moving content · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who undoes an import and answers *keep*, I want what I kept to stay whole.

## Context

Found on 2026-12-30 by a review of what 0.117.0 changed. Not tried: read from the code. Two faults beside story 985.

- `crombolo site revert <run> --resolve <media key>=skip` keeps the item's fields and puts the old file back under it (`revertMedia`, `packages/server/src/bundle-media-files.ts`, is called without the answers). Bytes put under that key since are replaced without a question. So in 0.116.0.
- An undo with nothing to ask commits its content and the server stops; somebody edits the dictionary from another server; the first starts again and puts the old dictionary over the edit, because the answer was noted at the start (`packages/server/src/revert-import.ts`). New with stories 985 and 1064; the window is short.

## Acceptance criteria

- [ ] A test shows each first, on SQLite and Postgres.
- [ ] A media item answered `skip` keeps its file as well as its fields, and bytes changed since are asked about.
- [ ] An undo taken up again asks about the dictionary as it is then, not as it was when the undo began.
- [ ] No new `crombolo` command, and no operation added.
- [ ] Release notes.
