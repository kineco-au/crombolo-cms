# 1152 — What is in the recycle bin goes by itself after a time

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1150, 1151

## Story

As someone who runs a site, I want what was deleted long ago to go without anyone emptying the bin, and to know when, so that the bin holds what someone may still want.

## Context

**Decided by the maintainer, 2026-12-30:** the recycle bin is a list, not a place. The rows stay as they are, under the bin’s root, with their ids, versions and comments. Nothing in the bin can be edited, moved, nested, sorted or published, in Main or from a workspace. *Restore* is a change with no workspace (`1148`), to where the item was or to another place. *Delete permanently* and *Empty* stay. What is in the bin goes by itself after a number of days. Every command, protocol capability, Management API route and webhook that names the bin keeps answering.

`943` keeps the files of deleted media for 30 days (`CROMBOLO_DELETED_MEDIA_DAYS`). Pages, and anything still in the bin, wait for ever today.

## Plan

**What is so today,** read in the code and not run

- When something went to the bin is `trashed_date`, on `document` and, for a Library folder, on `node`. What was binned before 0.16.0 has none.
- Deleting from the bin gives what the item held to the change that deleted it (`keepBelowInBin`), so *Changes* can still undo it, without its versions or comments (`1156` keeps the versions, for what goes by itself too). Media in no change is given a change of whoever deleted it. **Where nobody did, nothing is recorded and the files go at once** (`content-events.ts`): a job that called the operation as it is would lose old media for good.
- Nothing erases: `--permanently` (`943`) takes the files of media, and the change keeps the rest. `1036`, in this release, adds it.

**What is changed, in order**

1. **The setting** `recycleBinDays`, `CROMBOLO_RECYCLE_BIN_DAYS`, in `config.ts` and `settings.ts`.
2. **When the days start:** the later of `trashed_date` and the day expiry began on this site, a `key_value` row `Crombolo.RecycleBin.ExpiresFrom`. The first run writes it. It is taken away where expiry is off, so turning it on doesn’t empty an old bin that night. No migration.
3. **The job,** hourly beside the one for deleted files (`jobs.ts`), by one server at a time under its lock. It takes what is due in parts, oldest first, through `deleteFromBin` of the three trees, each asked again under the lock. It does nothing while writes are paused.
4. **Recorded:** by nobody, as *Removed from the recycle bin after 30 days* in the audit log. What is in no change is kept in one change of that run, media with its files, so that nothing is lost sooner than today.
5. **Passed over,** and tried again the next hour: what an open or scheduled change restores (`1151`), and what an extension or an access rule protects. Each is logged once.
6. **An open workspace that had changed the item** is asked at its publish, as when someone empties the bin (`gone`).
7. **`goesAt`** in the bin’s list: null where nothing goes by itself.
8. ***Delete permanently* and *Empty*** keep their operations, rights and commands, and go through the same function. It takes `permanently`, which `1036` fills in: a deletion that gives nothing to a change.

**Decided by the maintainer, 2026-12-30:** 30 days, which a site can change or turn off. They are counted from the deletion or from the upgrade, whichever is later: what was in the bin already goes 30 days after the upgrade, and something deleted a week after it goes 30 days after that deletion. The day a site turns it on again counts as the upgrade does.

**Decided by the maintainer, 2026-12-30:** *Delete permanently* and *Empty* are done in Main at once, as today, with the rights they ask today, a confirmation and a line in the audit log.

**Decided by the maintainer, 2026-12-30, last of that day's on this:** the back office has no *Delete permanently*. The bin's *Delete* and *Empty* ask with a plain confirmation and are the ordinary delete: what the change kept stays, and its undo still brings the item back. Deleting permanently is `--permanently` on `crombolo content delete` and `crombolo recycle-bin empty`, here and with `--profile`, with the rights the bin's delete and empty ask. What is kept is erased by itself after a time in `1158` (0.119.0). In this story the bin's two actions are *Delete* and *Empty*, whatever a line below calls them.

**Decided by the maintainer, 2026-12-30:** `1036` is in 0.118.0, and *Delete permanently* means what it says there: nothing is kept anywhere. The ordinary delete from the bin, and what goes by itself, are kept by the change that deleted them, as today, and are never called permanent. Where this story says *Delete permanently* for the action there is today, it is the ordinary one.

**Settled here.** The files of media that goes by itself are kept their `CROMBOLO_DELETED_MEDIA_DAYS` from that day, as when the bin is emptied. Webhooks hear what they hear when one item is deleted from the bin, and not *recycle bin emptied*.

**Tests,** the first failing first, on both databases: `tests/bin-expires.test.ts` with a clock (a day before and after, no date, off and on again, the day of the upgrade, a branch, one restored at that moment, one an open change restores, media in no change with its file, a server stopped partway, two servers at once, paused); `recycle-bin empty` and `list` both ways round.

**What may break.** People who used the bin as a store lose that: the release notes and `crombolo upgrade check` say how many items are there and from when they go. A 0.117.0 server beside this one runs no such job, and sees items gone as if someone had emptied the bin.

**Order and size.** M. After `1151`, before `1154`. `1036` builds on it: it adds erasing to the one function of step 8. Nothing to draw but the day in `1154`’s list.

## Acceptance criteria

- [x] What has been in the bin for the number of days goes by itself, with what went there with it, for pages, media, Library items and folders, once, however many servers run. *`tests/bin-expires.test.ts`, for a page, a media folder, a Library item and a Library folder, with two servers at once.*
- [x] Nothing goes on the day of an upgrade, or on the day a site turns this on. The days start at the deletion, or at the upgrade or the day it was turned on where that is later. They are 30 unless the site says otherwise, and none where it is off. *the same file, "what was there at the upgrade", "off, nothing goes" and "as many days as the site says".*
- [x] Undoing the change that deleted it, in *Changes*, brings it back afterwards as it does after the bin is emptied today, and media with its file while that is kept. *the same file, for each kind, and "media: its file is kept its own days".*
- [x] What an open change restores doesn’t go while it is open. *the same file, "an open change restores", for each kind.*
- [x] The audit log says what went and why, and the bin’s list says when each will. *the same file, and `tests/recycle-bin-goes-cli.test.ts`.*
- [x] *Delete* and *Empty* are done in Main at once, with the rights they ask today, and are in the audit log. *their code asks what it did; `crombolo recycle-bin empty` is tried in `tests/recycle-bin-goes-cli.test.ts`.*
- [x] `crombolo recycle-bin list` says when each goes, and `crombolo recycle-bin empty` answers as before. No new command: nobody starts it. *`tests/recycle-bin-goes-cli.test.ts`, here and with `--profile`.*
- [x] The passing of the days joins the sequences of `938` as a step of the clock, on one site and with the second site of `1049`. *`tests/operation-days.test.ts`, and one seed in five of the sequences. A Library folder is tried on one site only: until `1078` it stays out of the bin on another.*
- [x] Tested on SQLite and Postgres. `docs/configuration.md`, `docs/changes.md` and `docs/operations.md` say it. Release notes, heading *Upgrading*, and `bun run generate`. *the three files on both databases.*

## Implementation

**Failing first:** `tests/bin-expires.test.ts`, 25 of 25, as no server had anything to run.

**What runs** (`packages/server/src/bin-expiry.ts`, `packages/data/src/repositories/bin-expiry.ts`): `runBinExpiry` in `jobs.ts`, every hour. How it behaves is in `docs/changes.md`, "What goes from the recycle bin by itself".

**Chosen here**

- **No migration.** The day the count starts and whose turn it is are two rows of `key_value`.
- **A turn that ends by itself, not a lock held.** A lock on Postgres is held for a transaction, and the run has one for each item. Ten minutes, renewed for each item. What makes an item go once is that it is asked again in its own transaction.
- **The day is noted as the server starts too,** so the days are counted from the upgrade and not from an hour after it.
- **What is in no change** is kept in one change of the run, for pages and Library items as for media. A Library folder is kept with each thing in it. Its undo puts it back in the bin, for which the undo learnt to put a folder back there (`foldersBackInBin`).
- **Media announces each item** (`each`), as emptying the bin says it once for all.
- **The audit entry of media** now says why the site itself did something, as a page's did, and that of a Library item deleted from the bin has its name.
- **`goesAt`** is null until the days are counted, and a day that has passed where something keeps the item.
- **`permanently`** goes through `deleteFromBin` for media, the only kind that keeps files. `1036` and `1158` give it to the others.
- **`crombolo upgrade check`** counts what is in the bin only until the site has started on this release.

**Left as it is**

- A large media folder goes in parts, as when the bin is emptied. A server stopped between two leaves the rest in the bin, and the next run goes on.
- On a second site, a page brought back after its days goes last beside others, as any undo does until `1079`.

**In the pairs of `938`:** not as an operation, as nobody does it to an item. It is a step of the sequences.
