# 1158 — What is kept of a deleted item is erased after a time

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1036, 1152, 1156

## Story

As a site's owner, I want what a deleted page or Library item held to be erased by itself some time after it leaves the recycle bin, so that nothing deleted is kept for ever and nobody has to remember to tick a box.

## Context

Asked for by the maintainer, 2026-12-30, in place of a *Delete permanently* button on a change's page (`1036`, `1149`).

**What is so after 0.118.0.** An item leaves the recycle bin when somebody deletes it there or after its days (`1152`). The change that deleted it keeps its names, values and versions, so that the deletion can be undone, with no end. Somebody who needs an item gone sooner has `crombolo content delete --permanently <key>` (`1036`).

**Checked against the code,** 2026-12-31, read and not run. `1036` and `1156` aren't built, so what is said of them is from their docs.

- **The timer to copy is built** (`1152`): `createBinExpiry` (`packages/server/src/bin-expiry.ts`) and its repository, each hour from `jobs.ts`, one server at a time, passing over what an open change restores. `CROMBOLO_RECYCLE_BIN_DAYS` is 30, and **0 means never**.
- **The files of deleted media** have a time already (`943`, `deleted-media.ts`): `CROMBOLO_DELETED_MEDIA_DAYS` is 30, and there **0 means at once**. The two zeros mean opposite things.
- **No row says when an item left the bin.** A change's date is when the item went into the bin, and only the audit log has the later deletion. So a date has to be written.
- **`eraseItems` is to work by key, whether or not the item is there.** An item whose deletion was undone is back on the site under its key, and a timer that called it would take away that item's history. The timer has to pass those over.

## What it waits for

`1036` (`eraseItems`), `1156` (the kept versions) and, for public files, `1221`. `1152` is in.

- **Firm:** the date, the timer, what it passes over, the words.
- **Waits:** the exact list of what is erased, which is `1036`'s table. Step 1 is to read that and `erased.ts` again once `1036` and `1156` are in.

## To decide

**1. How long, and by which setting.**

| | Means for a site | For | Against |
|---|---|---|---|
| **A, 30 days after it left the bin, one setting for items and their files** (recommended) | `CROMBOLO_DELETED_DAYS`, 30 unless set. With the bin's 30 days, a deleted page can be had back for 60. `CROMBOLO_DELETED_MEDIA_DAYS` is still read, for media's files alone, where a site sets it | One time to know. A page and its picture go together | Two settings are read for a while |
| **B, 90 days for items, files as now** | An undo works for longer | More time to change one's mind | The page comes back without its picture after 30 days |
| **C, no time of its own: it goes as it leaves the bin** | The bin is the only safety | Simplest to say | It takes away the undo of a deletion from the bin, which `931` and `943` were asked for |

**2. On for a site that says nothing, and may it be turned off.**

| | Means for a site | For | Against |
|---|---|---|---|
| **A, on, and `0` turns it off** (recommended) | After the upgrade old deletions begin to go, 30 days later. `0` keeps them for ever, as the bin's `0` does | It is what the story asks: nobody has to remember | It takes away the undo of an old deletion from sites that never asked. The upgrade notes and `crombolo upgrade check` say so |
| **B, off until it is set** | Nothing changes until somebody sets it | Nobody is surprised | Most sites go on keeping everything |

**3. What was deleted before the upgrade.**

| | Means for a site | For | Against |
|---|---|---|---|
| **A, its days count from the upgrade** (recommended) | Nothing goes in the first 30 days | As the bin did at its upgrade (`1152`). Time to turn it off | What is years old stays a month more |
| **B, from when it was deleted** | Most of it goes in the first hour | Quickest | Gone before anyone has read the notes |

**4. The bytes of public files that a change replaced or took away** (`1221`). They are kept in the media store for the undo, and nothing removes them while the change names them.

| | Means for a site | For | Against |
|---|---|---|---|
| **A, they go after the same days** (recommended) | An undo after 30 days puts back the texts, and says which public files it couldn't | A site that deploys often doesn't keep every font and video it ever had, up to 8 GB a change | An old deploy can't be undone whole |
| **B, kept for good** | Any deploy can be undone whole | Nothing is lost | The store only grows |

The maintainer decided B for `1221` on 2026-12-31, for now. So this is put to them as reopening that answer, and until they say otherwise step 6 and its criterion are left out and the bytes stay.

The texts of templates, components and code are small and are never erased by this.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

**What is erased, and what stays**

| Of an item that left the bin 30 days ago | |
|---|---|
| Its values, versions, comments and what imports remember of it, in every change | Erased, by `1036`'s `eraseItems` |
| Its media file, and those only its versions named | Deleted, as now |
| Its name, who deleted it and when, in *Changes* and the audit log | Stays, as decided for `1036` |
| An item whose deletion was undone, or that an open change brings back | Nothing is touched |
| Backups, and other sites its changes went to | Not reached. Each site erases by its own time, as each bin goes by its own |

Each step is a commit, with its failing test first.

1. **Read again** `1036`'s table and `erased.ts`, and `kept-versions.ts` of `1156`.
2. **When it left.** An expand migration for 0.119.0, with the next free number: `change_item.left_bin_at`, null until then. It is written where the item's deletion from the bin is recorded: `keepBelowInBin` (`deleted-from-bin.ts`) and `keptWith` (`changes.ts`), which a person's deletion, an emptied bin and `1152`'s timer all pass through; the builder checks that nothing goes round them. One with no date counts from the day the site first started on this release, kept as `1152` keeps its own.
3. **What is due.** `erasesNow(items, now, days, from)`, pure, with a table of cases: too soon, no date, back on the site, brought back by an open change or an undo waiting, erased already, turned off.
4. **The timer,** `packages/server/src/deleted-expiry.ts`, beside the bin's and shaped like it: each hour, one server, a part at a time, each item asked again under the lock before `eraseItems`. The audit log says *Erased 30 days after it was deleted*.
5. **Media's files** take the same days: `deletedMedia(db, files, days)` is given the new setting where the old one isn't set. A `0` in the old one still means at once, for files alone.
6. **Public files.** The reference that keeps the replaced bytes ends after the same days, and `1221`'s own clearing removes them.
7. **What an undo says.** For an item: *Not back, as it was deleted over 30 days ago*. The rest comes back. Where nothing else would, the undo is refused with that sentence and changes nothing. A change's page says the same before anyone asks, and an export leaves the item out and says so. This is `1036`'s way with one more reason, so the row records which it was.
8. **Seen.** `crombolo recycle-bin list` ends with how many deleted items are still kept and when the next goes, here and with `--profile`, and with `-o json`. `crombolo upgrade check` says how many there are and the first day anything goes, beside what it says of the bin.

**What may break.** An undo of an old deletion, which is what the maintainer is asked in 2. The sequences of `938` that undo a deletion after the days have passed must expect the new sentence.

## Acceptance criteria

- [ ] A test shows each first, on SQLite and Postgres.
- [ ] What is kept of a page, a Library item and a media item is erased 30 days after it left the bin: a word only it had is found nowhere in the database, the site's folder or the media store. One server does it where several run.
- [ ] An item whose deletion was undone keeps all it has, and so does one an open change brings back.
- [ ] Undoing the change afterwards brings back the rest and names what it couldn't, and is refused in words where nothing would come back.
- [ ] Its name stays in *Changes* and the audit log.
- [ ] `CROMBOLO_DELETED_DAYS` is 30 unless set, `0` turns it off, and `CROMBOLO_DELETED_MEDIA_DAYS` does what it did.
- [ ] What was deleted before the upgrade stays for 30 days after it. `crombolo upgrade check` says how many items and from which day.
- [ ] Bytes of a public file that a change replaced go after the days, and those still served, or named by an open change, stay.
- [ ] `crombolo recycle-bin list` says how many are kept and when the next goes. `crombolo content delete --permanently` still erases one at once. No other command.
- [ ] A 0.118.0 server beside this one records a deletion with no date, and it counts as one from before.
- [ ] The step of time in the sequences of `938` (`tests/support/operation-days.ts`) passes these days too, and an undo joins it afterwards.
- [ ] The migration is undone in every test that rewinds.
- [ ] `docs/changes.md`, `docs/configuration.md`, the guide on deleting, the release notes and the upgrade notes say it.

## Design

None. The sentences of step 7 are approved with the build.

## Size

M, as it says, once `1036` is in. If `1036` moves to 0.119.0, the two are built one after the other.
