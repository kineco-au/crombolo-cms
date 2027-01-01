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

**Who may open and change it** is asked of both its places, Main's and where the workspace had put it, leaving out only that this is in the recycle bin. Judging it by where it is shown would have opened what the workspace wrote to somebody who couldn't open it before.

- `nodePlaces` (`packages/data/src/node-places.ts`) answers it for every reader. What is above the item only in the workspace is marked (`asOutside`, `packages/core/src/permissions.ts`): its page permissions count, and a start there doesn't reach the item. What *Target* itself was in is read from where the recycle bin says it came from.
- Changed besides: the content query and the media list take a start and page permissions from `HeldItem.rights`, and no longer from where the item is shown; a copy or deletion of what the item is in in Main asks for the item too (`pagesBelow`); the names of what an item is in leave out what is marked (`change-does.ts`); a copy's rule goes on counting *Target*'s (`rule-of-copy.ts`, `asMoved`).
- As they were, asking `nodePlaces` already: the Management API's checks and page previews (`access.ts`), page, media and Library operations (which ask Main as well), the workspace's own rights (`standsIn`), comments, `reach.ts`, `media-library.ts`, `publishing.ts`, `remote-undo.ts` and `access-pages.ts`. Trees, their pickers and the item search go by where Main has the item, before the deletion and after.
- Nothing of it is cached: places are read again for each request, so restoring *Target* puts everything back at once.

`tests/start-in-what-main-deleted.test.ts` compares every read of seven people before and after, for pages, media and Library items, with *Target* binned, restored and deleted for good.

`1272` changed what it expects with *Target* deleted for good: somebody who starts above both places keeps what they could open while *Target* was in the recycle bin. Until then they lost it.

The rules of the sequences (`tests/support/operation-rules.ts`) read such a move the same way. They took what was moved so to be in the recycle bin.

## A page's permissions that stopped counting

Found by the tests of who may open it, and mended with it. A page can be refused to a group by permissions set on a page above it. Say *Read* was refused so on *Shop*, *Target* was in *Shop*, and a workspace moved *Below* into *Target*. Nobody of that group could open *Below* in the workspace. Once *Target* was moved to the recycle bin in Main it was no longer in *Shop*, so they could open *Below* there, with what the workspace had changed in it, if they were a member of the workspace.

- **Which releases have it:** 0.116.0, 0.117.0 and 0.117.1. Since 0.116.0 (`890`) a page is judged in a workspace by where the workspace has moved it. Before that it was judged by where Main has it.
- **Now** what *Target* was in counts as it did before it was binned: `tests/start-in-what-main-deleted.test.ts`, “those of shop still hold what was moved below it”.

## Acceptance criteria

- [x] What the workspace shows and refuses once *Target* is gone is said here, from a test.
- [x] The decision is written here, with who made it: none was needed, as said above.
- [x] The page can be deleted in the workspace and the workspace published: `tests/moved-into-what-main-deleted.test.ts`.
- [x] Both sequences pass and are off `tests/support/operation-pairs-waiting.ts`, and stay as tests, on SQLite and Postgres.
- [x] No operation is added, so nothing joins the pairs and sequences of `938`, and no new `crombolo` command.
- [x] Release notes.
