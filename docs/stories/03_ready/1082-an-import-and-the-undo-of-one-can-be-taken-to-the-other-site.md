# 1082 — An import, and the undo of one, can be taken to the other site

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** 1049

## Story

As somebody who runs two copies of a site, I want an import I undid to be undone on both, so that they are the same again.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **The undo of an import** can't be fetched (`bundle-before-files`), or its Library folder stays on the other site.
- **Imported again after being deleted for good:** what was deleted stays in the other site's bin, unsaid.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

An import made before the files of changes were kept can't be carried whole; it still says so.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Until it is fixed the release notes of 0.117.0 say what is known.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] The undo of an import is taken as any change is. What can't go with it is named, and the rest goes.
- [ ] What an import makes again comes out of the other site's bin.
- [ ] Each sequence kept for these passes and is off the list, and stays as a test.
- [ ] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [ ] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
