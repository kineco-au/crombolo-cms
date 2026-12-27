# 891 — A picture added in a workspace can be moved and deleted there

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.116.0
**Depends on:** 890

## Story

As someone working in a workspace, I want to move or delete a picture I added there, so that a mistake doesn't have to be published or the whole workspace thrown away.

## Context

Found while testing `890`, 2026-12-26. Moving, binning or deleting a media item made in a workspace answers 404 there, for an administrator too, and so does deleting a page made there. The delete in
`packages/content/src/media-operations.ts` takes only Main's kind of media item. `docs/workspaces.md` says media is moved and deleted there as pages are. Main's
own media can be moved there.

## Acceptance criteria

- [x] A test shows each fault first: move, bin and delete, of a media item and of a folder with some in it; and delete of a page.
- [x] Each works in the workspace, by whoever may do it to Main's, and changes nothing in Main or in another workspace.
- [x] An item made there and deleted leaves nothing to publish, and its file is removed, unless something else there still uses it.
- [x] One still used by a page in the workspace is said, as it is in Main. (`tests/workspace-used-by.test.ts`, with `903`.)
- [x] The back office offers only what works. The same with `crombolo media move` and `delete`, with `--workspace`, here and with `--profile`, each run by a test.
- [x] No new command. The docs say so, with tests on SQLite and Postgres and release notes.
