# 1271 — A page published or taken down with those below it, in a workspace, takes the pages the workspace has there

**Epic:** I — Hardening · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1265

## Story

As an editor working in a workspace, I want a page published or taken down with the pages below it to take the pages the workspace has there, so that what goes live or down is what I see below it.

## Context

Found 2026-12-31 by reading for the slip of `1265`: a branch read where Main has it, in a workspace that has moved pages. Tried on SQLite before the mend, where all 21 tests of `tests/published-below-in-a-workspace.test.ts` failed:

- **Taking down with those below**, from the back office and with `crombolo content unpublish --descendants`, took down a page the workspace had moved out, and left live one it had moved in. It listed the same wrong pages. It was refused to somebody who may not change the place a page had been moved to, though that page was no longer in the branch. It is so in 0.117.1 too.
- **`crombolo content publish --descendants`** in a workspace, which came with `1120` and is in no release, had the same pages wrong. It also brought the pages back one at a time, so a refusal halfway left some of them back; and it named the pages that were live already without asking whether the person may open them.

**Decided 2026-12-31:** every page is asked about before any is written, and the whole is refused if one may not be done. The refusal names no page.

## Implementation

- **One reading:** `branchHere` (`packages/data/src/repositories/documents.ts`), from the same rows a copy of the branch takes (`1265`). The back office's action (`targetsOf`, `packages/server/src/publishing.ts`) and the command (`publishContent`, `packages/server/src/content-commands/publish.ts`) both use it. In Main it is what it was.
- **All or nothing:** `bringBackRefusal` asks *Publish* and *Read* of every page, those that are live already too, and `bringBackMany` brings back in one transaction those that are down (`packages/content/src/operations.ts`). A dry run gives the same refusals.
- **The pairs and sequences of `938`** don't have these two. They are the writes of the Management API, and neither is one: publishing with those below is refused there in a workspace, and taking down with those below is the back office's own address and the command's. `tests/published-below-in-a-workspace.test.ts` has the cases after a move out, a move in and a delete.
- The Management API's publish with descendants is refused in a workspace as before.

## Acceptance criteria

All in `tests/published-below-in-a-workspace.test.ts`, which failed before, on SQLite and Postgres. In Main as it was: `tests/content-operations.test.ts` and `tests/content-hosted.test.ts`, unchanged.

- [x] In a workspace, taking a page down with those below it takes the pages the workspace has there, and lists those, from the back office and with the command.
- [x] Somebody who may not change the place a page was moved to can take down the branch it was moved out of; somebody who may not change a page moved in is refused, and nothing is taken down.
- [x] `crombolo content publish --descendants` in a workspace brings back the pages the workspace has there, all of them or none, and a dry run says the same.
- [x] It is refused whole where one page isn't the person's to publish or to open, live or down, and the refusal doesn't name the page.
- [x] In Main both are as they were.
- [x] The same tests pass on Postgres.
- [x] No new `crombolo` command. The release notes say what was wrong at taking down.
