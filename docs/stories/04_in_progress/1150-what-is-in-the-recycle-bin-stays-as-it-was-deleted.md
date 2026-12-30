# 1150 — What is in the recycle bin stays as it was deleted

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1126

## Story

As an editor, I want what I deleted to stay as I deleted it, so that what comes back is what went.

## Context

**Decided by the maintainer, 2026-12-30:** the recycle bin is a list, not a place. The rows stay as they are, under the bin’s root, with their ids, versions and comments. Nothing in the bin can be edited, moved, nested, sorted or published, in Main or from a workspace. *Restore* is a change with no workspace (`1148`), to where the item was or to another place. *Delete permanently* and *Empty* stay. What is in the bin goes by itself after a number of days. Every command, protocol capability, Management API route and webhook that names the bin keeps answering.

About 20 of the stories of 0.117.0 are mainly about an item’s place or text changing while it was in the bin, or about what an undo makes of that (`1017`, `1023`, `1045`, `1050`, `1060`, `1065`, `1084` among them). This story ends the ways in. `1151` is the way out.

## Plan

**What is so today,** read in the code and not run. Publishing an item in the bin, and making or moving something into it, are refused already. The rest is not:

- `update`, a version put back, a rename, a move out and an order inside a binned branch are done in Main. `1119` ends them in Main as it ends every direct write there, and leaves them in a workspace.
- A workspace can edit what is in Main’s bin, move it out (`move` in `documents.ts`, story `935`) and delete it. The same holds for what the workspace has put in the bin itself.
- One item can be deleted or restored out of the middle of a binned branch.
- The Umbraco screens hide *Save* and *Publish* on an item in the bin already, so what is left comes from the API, the commands and the plugin’s own screens.

**What is changed, in order**

1. **One question,** `inBinRefusal(repo, nodes)` in `packages/content/src/`, asked by `operations.ts`, `media-operations.ts` and `element-operations.ts` before anything is written, and again under the lock. It reads `placesOf`, so it knows Main’s bin and what the workspace has put there itself. It answers 409: *“About” is in the recycle bin. Restore it first.*
2. **It is asked by** an edit, a version put back, a rename, a move, an order, taking down, who may see it, hostnames, and a deletion from inside a workspace. A selection with one such item is refused whole, naming it.
3. **Only the item that was deleted** is restored or deleted for good. One that went with it is refused, naming what to restore: *“Team” was deleted with “About”.*
4. **What a workspace itself has put in the bin** is taken back by undoing that in the workspace, as now (`DELETE workspaces/<key>/changes`). Moving it out is refused.
5. **Below the operations nothing is refused:** the publish, an undo, an import and a change from another site go on using `DocumentRepository.move`. An import of an item in the bin takes it out, as now.
6. **`backInBin`,** and what else `1119` leaves without a caller, goes. What an undo of a change recorded by 0.117.0 still needs stays.

**Settled here.** Reading, comparing versions and copying from the bin stay: they change nothing in it. A type or language that is removed, a member group renamed and `content check --repair` still reach items in the bin, as they are changes to the site and not to the item. Comments wait with the item, as now. A request to delete an item for good without the bin, which only the API makes, is not changed.

**Tests,** the first failing first, on both databases: `tests/bin-is-frozen.test.ts`, a table of each operation for pages, media, Library items and folders, in Main, in a workspace over Main’s bin, and over what the workspace binned; one binned between the asking and the lock; one out of the middle of a branch. `out-of-the-recycle-bin*.test.ts` and `workspace-out-of-a-binned-branch.test.ts` are rewritten for `1151` or go. In `tests/support/operations.ts`, `inBin` answers refused, not `may`.

**What may break.** A script that edits in the bin gets a 409 in words. A workspace open through the upgrade that had edited an item in Main’s bin, or moved one out, is published as it stands. A 0.117.0 server beside this one still takes such writes until it is replaced; nothing here relies on there being none.

**Order and size.** M. After `1126`, beside anything, and before `1151` and `1124`. No migration. Nothing to draw.

## What the test showed first

`tests/bin-is-frozen.test.ts`, run on SQLite before anything was changed: 20 of its 29 tests failed. In Main and from a workspace, over Main’s bin and over the workspace’s own, each of these was done to a page in the bin, and to one deleted with it: an edit, a version put back, a move, an order,
taking down, a members-only rule set and taken off, and in Main a publish, a time and a hostname. A workspace could set it to go live again, and delete it. The same held for media, but for a version put back or deleted, which said only *It is in the recycle bin*, and for Library items and folders. One item was restored, and moved, out of the middle of a deleted branch. An item binned
between the asking and the lock was changed too.

The plan was read and not run, and had it that publishing was refused already: the Management API said yes to a publish of a page that was not live and had nothing new, and to a time.

## Implementation

- **`inBinRefusal`** (`packages/content/src/in-bin.ts`) is the one question, for the first of the items that is in the bin where it is asked. `change` is anything done to an item, `remove` restores it or deletes it for good, which only the item that was deleted may be. It says the name of what an item went with to whoever may open that, and *what it was in* to anyone else.
- **It is asked** in `operations.ts`, `media-operations.ts` and `element-operations.ts` after the permission and before anything is written, and in the transaction under the tree lock, where `InBinError` undoes the write. Every actor is asked, extensions and the system’s own too.
- **What wrote below the operations** asks it as well: who may see a media item (`media-access.ts`, `media-library.ts`), the publishing plugin’s take down, bring back and time (`publishing.ts`), a page’s rule from `crombolo members` and `crombolo content access` (`member-admin.ts`), `crombolo domains set` and `clear` (`domains.ts`), and a Library folder deleted by its address.
- **`crombolo recycle-bin restore <uuid>`** of one that went with something else says so, here and with `--profile`, where it said that it was not in the bin.
- **Deleting to the bin again** what is there stays no change in Main. From a workspace, of what Main binned, it is refused.
- **Media rules are asked once,** before the rule is written: they are kept outside the tree lock.
- **`backInBin` stays.** The plan had it go, with what `1119` leaves without a caller. `1119` has not landed, and the undo of a change that 0.117.0 recorded, or of an import, still puts back what it took out of a branch with it (`change-undo.ts`), which the plan keeps. `inBinAlready` had no caller left, and went.
- **The bin’s own files:** `domains.ts` applied as a site starts is a change to the site, and still reaches a page in the bin.

**Tests.** `bin-is-frozen.test.ts` is the table, on both databases. `bin-is-frozen-cli.test.ts` has the commands, here and with `--profile`. Some 20 older test files had changed or moved something in the bin, `workspace-out-of-a-binned-branch.test.ts` and `out-of-the-recycle-bin.test.ts` among them.
They now begin from what 0.117.0 left, made below the operations by `tests/support/out-of-the-bin.ts`, and hold that it is published, asked about, undone and sent to another site as before. One test went, in `recorded-change-kept-to.test.ts`, of an item moved out of the bin by hand in Main, as nobody can; those that held that such a move works hold that it is refused.

**The pairs and sequences of `938`.** In `tests/support/operations.ts` each operation on an item in the bin is meant to be refused, but for a copy, and a restore or a deletion of what was deleted alone. The two sequences that waited for this story are kept. The first, *put in order inside what is binned*, is kept for one site: on a second the undo puts the page last, which is `1079`’s and has its own sequence.
Thirteen that waited for others, eleven for `1078`, one for `1079` and one for `1145`, no longer show their fault, as a step of each is refused, and are kept as refusals; so is *given a time in the bin*, which waited for `1122`. The pairs now make ready what goes to the bin last, which uncovered one fault that was there before: the undo of an edit makes live a page that was put in the bin and restored since. It waits in
`operation-pairs-waiting.ts` under those words, as it has no story yet.

## Acceptance criteria

- [x] A test shows each way in first. `bin-is-frozen.test.ts`, committed failing.
- [x] No operation a person, an extension or a command has changes an item in the bin, its place, its order, who may see it or whether it is live, in Main or from a workspace, for pages, media, Library items and Library folders. Each is refused with a sentence that says to restore it first. The table in `bin-is-frozen.test.ts`, which compares every table an item is kept in before and after.
- [x] Only what was deleted can be restored or deleted for good, not what went with it, and the refusal names what it went with. *is not restored or deleted by itself*, and *is not named to someone who may not open that*.
- [x] An item in the bin has the same id, versions, order below it and comments when it leaves as when it came. *comes back as it went*.
- [x] A workspace opened on 0.117.0 with a change to something in the bin is published, or asks what it asks today. `workspace-out-of-a-binned-branch.test.ts`, `out-of-the-recycle-bin.test.ts`.
- [x] The commands that change an item (`crombolo content`, `media`, `library`) give the same sentence, here and with `--profile`. No new command: it refuses. `bin-is-frozen-cli.test.ts`.
- [x] No operation is added. In the pairs and sequences of `938`, each operation on an item in the bin is refused; a kept sequence that had such a step is kept as a refusal or dropped with why. Above; none was dropped.
- [x] Tested on SQLite and Postgres. `docs/workspaces.md` and `docs/changes.md` say it, and lose what they said of changes in the bin.
- [x] Release notes: what is in the bin can’t be edited, and one item can’t be taken out of a branch that was deleted whole. `bun run generate`.
