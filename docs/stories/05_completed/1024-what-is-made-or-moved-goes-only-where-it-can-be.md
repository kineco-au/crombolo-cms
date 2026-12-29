# 1024 — What is made or moved goes only where it can be

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want an item to go only where it can be, judged as I see it, so that it is in the lists and can be published.

## Context

Found by the random sequences of `938`, 2026-12-29. Each fault is reproduced, in its fewest steps, by a named test in `tests/support/operation-sequences-kept.ts`, which is on the waiting list and comes off it with the fix. None is traced to its line yet.

- **Main can make or import under something only a workspace has.** It says that it is done, and the item is in no list. The Management API also makes an item under a Library *item*, which can hold none.
- **An import `--under` a page puts media inside the page,** where the media library doesn’t show it, unsaid. Reproduced on SQLite while `984` was built (`underOf` and `misplacedUnder` in `packages/transfer/src/check.ts`). A Library item looks open to the same, from reading.
- **What a workspace moves is judged by where Main has it.** Taken out of Main’s bin, or out of a page taken down, it can’t be set to go live: *There is no such page*.
- **Put back in a workspace to where Main has it, it stays as the workspace had it.**
- **A workspace can put in order, move into or delete what is in Main’s bin,** then can’t be published.
- **A workspace can move two pages each into the other.** Its publish is refused, with a wrong reason. Main is unharmed.
- **What a workspace takes out of Main’s bin isn’t last** where it goes, once published.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Nothing is made, moved, copied or imported under something the place it is done in hasn’t, that is in the bin there, that can hold none, or that is below itself. It is refused, saying which.
- [x] A workspace judges what it holds by where the workspace has it, for a move, going live, a time and an order.
- [x] Put back to how Main has it, an item is no change of the workspace’s.
- [x] A workspace that says each step is done can be published, unless Main changed since, and the reason given is the real one.
- [x] What is taken out of the bin goes last, as anything moved does.
- [x] Its tests are off the waiting list of `938`, and pass, and five minutes of `bun run docker:test:sequences` find nothing more of its kind.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed** (`tests/workspace-goes-where-it-can.test.ts`, and the entries of `938`). Every fault came from reading an item’s place from its row in Main (`node.trashed`, `node.path`) when a workspace has it elsewhere, or from not asking about the parent at all. Main found a workspace’s item by its key and made things in it.

**Two questions, each asked in one place.** Where an item is, as Main or a workspace has it, is `placeOf` (`1021`). Whether another can go into it is `whyNotInto`, beside it in `packages/data/src/repositories/documents.ts`: it isn’t there, it is in the bin, it can hold none, or it is below the item itself. Making, moving, copying, restoring and ordering ask both, in the repository, so the back office, the API, the command line and an import get the same answer. A folder’s parent is checked as well (`folders.ts`).

**Undoing in a workspace.** Each item goes back after what it goes back into (`parentsBackFirst` in `change-undo.ts`), as nothing moves into what is still in the bin. One that a publish moved out of a branch it binned was otherwise left where the publish put it.

**Publishing.** What a workspace made goes into Main before anything is moved, so what it made can hold what it takes out of the bin. `takenAway` in `publishing.ts` judges what may be set to go live.

**Times.** No page in a workspace has a time of its own: *A workspace goes live whole, so its pages are not scheduled on their own.* That stays.

**Imports.** `--under` puts there only what the place can hold (`underOf` in `packages/transfer/src/check.ts`). Where it can hold nothing the package brings, the import is refused (`place-holds-none`), saying what to choose. Where a package brings pages and the media they use, and `--under` names a page, the pages go there and each media item goes where the file has it, with a finding that says so (`not-under`). Refusing the whole package would have left no way to import such pages under a page.

**Left to `1014`:** a Library item in a folder can’t be set to go live in a workspace, taken out of the bin or not, because a folder is never published. The Library’s half of *taken out of the bin, then set to go live* waits for it.

**Runs,** 2026-12-29. SQLite: the story’s tests, all the pairs and the sequences kept. Postgres: the story’s tests and the sequences kept. The last five minutes of sequences did 10,081 and found nothing of this kind. What Main has binned since can be deleted by a workspace, so two published together (`967`) no longer refuse *bin, then delete*, as one after the other doesn’t.
