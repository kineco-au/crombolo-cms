# 1151 — Restoring something is a change

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1148, 1150

## Story

As an editor, I want to bring back one thing I deleted, with what was in it, so that I can look it over and publish it, and so that it is a change like any other.

## Context

**Decided by the maintainer, 2026-12-30:** the recycle bin is a list, not a place. The rows stay as they are, under the bin’s root, with their ids, versions and comments. Nothing in the bin can be edited, moved, nested, sorted or published, in Main or from a workspace. *Restore* is a change with no workspace (`1148`), to where the item was or to another place. *Delete permanently* and *Empty* stay. What is in the bin goes by itself after a number of days. Every command, protocol capability, Management API route and webhook that names the bin keeps answering.

An undo takes back a whole change. Someone who deleted ten pages and wants one has only the bin.

## Plan

**What is so today,** read in the code and not run

- `restore` in `documents.ts` writes to Main at once. The item comes back last among its siblings and as a draft (`919`), in no workspace (`#refuseInWorkspace`).
- A workspace can already bring an item out of Main’s bin, as a `move` row that says it stood there (`935`), and its publish takes it out with all that is below it. An undo in a workspace uses this, then `bringBack` for each language (`pageBack`, `change-undo.ts`).
- What each item was live in is kept by the change that deleted it (`binnedBelow`, `servedBefore`). `readUndo` reads a whole change; nothing picks one item out of it.
- Media binned by hand is in no change. Nor does any workspace hold a Library folder.

**What is done, in order**

1. **A small trial first,** on a branch, once `1148` has landed. One workspace deletes four pages. One of them has two pages below it, a members-only rule, a place between two others, English live and Danish down. Restore that one through a change with no workspace, publish it, and compare the site before and after with `wholeSite` (`tests/support/whole-site.ts`), on both databases: the same but for what is live. Then undo it. **Stop and go back to the maintainer if** a language’s text can’t come back as it was; the page or one below it is open to anyone it was closed to; anything else that change deleted is touched; or it needs a table of its own.
2. **`restoreOf(db, key, target)`** in `packages/server/src/restore-one.ts`: the item, all below it, and what the deleting change says of each, by the readers `change-undo.ts` has (`changeThatBinned`, `binnedIn`, `comesOut`). Where no change says, it says so.
3. **The change,** made by `1148`’s helper and named *Restore <name>*: `move` to the place it had, with its number in the order and `givingWay`, or last in the place that was named; unpublished in every language; then `limitsBack` for who may see it. All of it is refused, and nothing left, where one part can’t be done.
4. **Refused, as now:** its type is gone (`1026`), its sign-in page is in the bin (`816`), or its place is gone or in the bin (*Name another place*).
5. **A Library folder** is named in the change, and the publish takes it out before the items in it are placed. `1078` keeps folders with a change the same way; whichever is built first makes it.
6. **The routes there are** make the change and publish it at once: `PUT recycle-bin/…/restore` for the three trees and folders, and the protocol’s `recycle-bin/{key}/restore`. The body and a good answer are as they are, with `change` added. A large media branch still answers `queued`, and the job makes and publishes the change.
7. **`crombolo recycle-bin restore <item> [--to <place>]`** names the change it made.
8. **The bin as others see it.** An item an open change restores stays in the bin until that is published. A second restore of it is refused, naming the first where the person may open it.

**Decided by the maintainer, 2026-12-30:** what is restored comes back unpublished in every language, as today, pages and Library items alike, since what it uses may have changed since it was deleted. *Publish…* (`1118`) is the step after. Undoing the change that deleted it still brings everything back as it was, live.

**Decided by the maintainer, 2026-12-30:** the *Restore* right alone is enough, as today, and no approval is asked, as nothing goes live by it. Media asks its own right, as today. The rights to publish, and a workflow, are asked at *Publish…*. A change made by a restore is the one that reaches Main without the right to publish: only while it holds the restore and nothing else. After *Edit in workspace* it is asked what any change is.

**Settled from that:** *Restore* in the back office publishes its change at once, as it restores at once today. Nothing goes live by it, so there is no time to choose.

**Settled here.** *Edit in workspace* on the change is how something is restored and edited before it goes live. Undoing a restore deletes the item again, to the bin, with its days from then. Restored to another place, an item is under that place’s rules.

**Tests,** the first failing first, on both databases: `tests/restore-is-a-change.test.ts` (the trial’s site, one of ten, to another place, a sibling put in its place since, nothing recorded, a type gone, two at once, refused halfway, undone), for pages, media, Library items and folders; `tests/restore-opens-nothing.test.ts` for the rules; the commands both ways round.

**What may break.** A webhook hears of it at the publish. A 0.117.0 server beside this one restores straight into Main, as a draft; the change here is then refused as already restored.

**Order and size.** L, and the riskiest of `1150` to `1155`. The trial right after `1148`, the rest before `1119` and `1124`, so that their table and steps are written once. No migration. The dialog is drawn with `1154`.

## Acceptance criteria

- [x] The trial was made first, and what it found is written here. ("The trial", below.)
- [x] One item is restored out of a change that deleted several, with all that was below it, and nothing else that change did is touched. (`restore-is-a-change.test.ts`: “one of three comes back where it was”, for each kind, and “one of several deleted pages comes back”.)
- [x] It comes back where it was among its siblings, or in the place that was named, with its id, its versions, its comments and who may see it. (The same, with “to a place that is named, last in it” and “one put in its place since gives way to it”. Media deleted by hand in Main is last: below.)
- [x] It is unpublished in every language, with the text it had, and *Publish…* puts it live. (“put live again by itself, with the text it had”.)
- [x] What is restored is open to nobody it was closed to. (`restore-opens-nothing.test.ts`.)
- [x] Nothing in Main changes until the change is published. It is listed with the changes. While it waits it can be scheduled, sent and discarded, and once published it can be undone. (“a restore that waits”, for each kind: scheduled, discarded, refused where it is out already. Once published it is undone in every test of the first criterion. No approval is asked, so there is nothing to send.)
- [x] Someone with the *Restore* right and no right to publish restores, and nothing else reaches Main by it. Someone without it is refused. It is the same from the back office, the API and the command line. (`restore-rights.test.ts`, each way.)
- [x] `crombolo recycle-bin restore`, with `--to`, does it here and with `--profile`, and has its MCP tool. (`restore-is-a-change-cli.test.ts`, both ways round; the tool was there and says the change now, `mcp-tools.test.ts`.)
- [x] Restoring as a change, to the old place and to another, joins the pairs and sequences of `938`, on one site and with the second site of `1049`. (`restore` and `restoreTo` in `tests/support/operations.ts`, and the kept sequences named “(1151)”.)
- [x] Tested on SQLite and Postgres. `docs/changes.md`, `docs/workspaces.md` and `docs/permissions.md` say it. Release notes, and `bun run generate`.

## The trial

Made on 2026-12-31, before anything was built, in `tests/restore-is-a-change.test.ts`, on SQLite and Postgres. The restore is written by hand in the test: `inOneStep` with one `move` in it, published by the route that publishes a workspace. **None of the four reasons to stop was met.**

- **Its text comes back** in both languages, the published one and the one that was down, for the page and the two below it. Compared with the site before the deletion, only what is live differs, and only on those three.
- **It is open to nobody it was closed to.** The members-only rule was still on the page.
- **Nothing else that change deleted is touched.** The other three pages are as the deletion left them.
- **No table is needed.** The place among its siblings is the `sortOrder` the deleting change keeps of it (`ChangeRepository.binnedBy`, then `topKept`). A `move` out of the bin already leaves every language unpublished.
- **Nothing in Main differs until the publish,** and undoing the change puts the site back as the deletion left it.

It did not try media, Library items or folders, an item no change says anything of, a rule that has to be put back, a named place, or versions and comments, which `wholeSite` does not compare. Those are for the tests of the build.

## The tests before the build

Made on 2026-12-31 and run on SQLite: 17 pass, 31 fail. What fails is that no change is made: nothing is listed, named or undone, nothing can wait, and the item comes back last. Two that were not about the change failed as well: a page’s own rule and that of a page below it, lost since the deletion, are not put back, and one whose place was opened to more people since comes back open to them, with nothing said. Going to a place that is named, two at once, the refusals and *Publish…* after it are as they should be already.

## Implementation

`docs/changes.md`, "Restoring is a change", says how it behaves. No migration.

- **What comes back** is read by `restoreOf` (`packages/data/src/repositories/restore-of.ts`). It is in the data package and not in `packages/server`, as the publish in `packages/content` reads it too.
- **The change** is made by `createRestoring` (`packages/server/src/restore-one.ts`) with `1148`’s `inOneStep`. Every way of restoring goes through `operations.restore`, its media and Library twins, and this. Whether editing is paused is asked first, so nothing is begun that has to be taken away.
- **A change is known for a restore by what it holds** (`restoreHeld`, `packages/content/src/restore-change.ts`): one move out of the bin, and nothing else. Nothing is stored to mark it, and one more thing in it makes it any other change.
- **The publish** (`workspace-merge-run.ts`) takes the item out of the bin, a Library folder before what is in it, and puts back who might see it (`limitsBack`). It does that for every publish that takes something out of the bin, a workspace’s too, as the gap was the same. A change from another site says itself who may see what it brings.
- **A second restore** is refused by what is open: `movingOutOfBin` in `workspaces.ts`.
- **On another site** what is restored now has its place among its siblings (`placeAmong`, `change-transfer.ts`). It went last there, as it did here before.

**Chosen while building**

- Where no place is named and the old one is gone, the restore is refused on the Management API as well. It went to the top level there and was refused from the command line. An explicit top level, which the back office sends, still goes there. A test of `930` says so now.
- Media deleted by hand in Main comes back last: such a deletion is in no change, so nothing has its place.
- A large media branch is restored by its job, so the answer has the job and no change.
- A restore can be kept waiting by code only (`restoring(…, { wait: true })`). No screen or command asks for it, as *Restore* publishes at once. It is how the tests show one that is scheduled, discarded and refused.
- “Sent” needs nothing: no workflow covers a change that only restores. Made a workspace, it is sent as any is.

**In the pairs and sequences of `938`:** `restore` now makes a change on every tree, and `restoreTo` is new, to a place that is named. Both are tried with everything else in Main, and with the second site, where sequences named “(1151)” are kept. A Library folder’s deletion isn’t taken by another site until `1078`, so neither is its restore. The new operation changes what a random seed stands for.
