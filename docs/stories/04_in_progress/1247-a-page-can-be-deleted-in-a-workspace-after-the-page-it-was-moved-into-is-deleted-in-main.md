# 1247 — A page can be deleted in a workspace after the page it was moved into is deleted in Main

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an editor, I want to delete a page in my workspace whatever was deleted in Main since, so that I'm not held up by somebody else's change.

## Context

Found 2026-12-31 by twenty minutes of random sequences on SQLite, seed 341262817, on the code of `1098`. The code before `1098` does the same.

One workspace moves *Below* into *Target*. Another deletes *Target* and is published. In the first, deleting *Deep*, which is in *Below*, is refused: “"Deep" was deleted with "Target". Restore "Target" first.”

**The same for media,** seed 145166106, found by six minutes of random sequences on SQLite on 2026-12-31: a workspace moves *Below* into *Target*. In Main something is made in *Below*, *Target* is deleted, and one more is made in what was made. In the workspace, deleting the last is refused in the same words.

In Main *Deep* was never in *Target*, and isn't deleted. In the workspace what it is in was moved to a page that is gone.

## What it is

A test on SQLite, `tests/moved-into-what-main-deleted.test.ts`, failing first. Once *Target* is in the recycle bin in Main:

- **The workspace shows** *Below* and *Deep* where Main has them, out of the recycle bin, and opens them.
- **It refused everything else** of both, for pages, media and Library items: changing, moving and deleting, putting in order what is below them, and making something there, most of it in the same words, “"Below" was deleted with "Target". Restore "Target" first.” That wasn't so.
- **The publish was refused** with “"Below": where it was moved to is in the recycle bin in Main, or beneath it there. Move it somewhere else first.”, and moving it was refused. Only undoing the move under *Changes* helped.
- **With *Target* deleted for good** instead, all of that was allowed. But *Below* deleted then still had its move, and the publish asked for it to be moved.

**It is a fault, not a choice:** the publish asked for what the workspace refused, in words that weren't true. So nothing was put to the maintainer.

## Implementation

- `WorkspacePlaces.standing` (`packages/data/src/repositories/workspace-places.ts`) is where an item is for what may be done to it: as `of`, but a move into what Main has since binned or deleted counts for nothing. `DocumentRepository.placeOf` and `placesOf` answer it, so all that asks whether an item is in the recycle bin goes by it: a change, a move, a binning, a deletion, an order, and making something in it. A list or a search in the workspace has the item where its tree does (`workspace-held.ts`).
- Deleting such an item, or moving it to the recycle bin, ends its move (`#recordRemoval`), so the publish has nothing left to refuse.
- The publish is refused as before while the move stands, and once *Target* is restored the item goes there as before.

The rules of the sequences (`tests/support/operation-rules.ts`) read such a move the same way. They took what was moved so to be in the recycle bin.

## Acceptance criteria

- [x] What the workspace shows and refuses once *Target* is gone is said here, from a test.
- [x] The decision is written here, with who made it: none was needed, as said above.
- [x] The page can be deleted in the workspace and the workspace published: `tests/moved-into-what-main-deleted.test.ts`.
- [ ] Both sequences pass and are off `tests/support/operation-pairs-waiting.ts`, and stay as tests, on SQLite and Postgres.
- [x] No operation is added, so nothing joins the pairs and sequences of `938`, and no new `crombolo` command.
- [x] Release notes.
