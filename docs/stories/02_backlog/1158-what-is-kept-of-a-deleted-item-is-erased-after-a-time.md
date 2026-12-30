# 1158 — What is kept of a deleted item is erased after a time

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1036, 1152, 1156

## Story

As a site's owner, I want what a deleted page or Library item held to be erased by itself some time after it leaves the recycle bin, so that nothing deleted is kept for ever and nobody has to remember to tick a box.

## Context

Asked for by the maintainer, 2026-12-30, in place of a *Delete permanently* button on a change's page (`1036`, `1149`).

**What is so after 0.118.0.** An item leaves the recycle bin when somebody deletes it there or after its days (`1152`). Unless *Delete permanently* was ticked (`1036`), the change that deleted it keeps its names, values and versions, so that the deletion can be undone, with no end. The files of deleted media are different: they are kept for 30 days, or `CROMBOLO_DELETED_MEDIA_DAYS`, and then deleted (`943`, `961`). Somebody who needs an item gone sooner has `crombolo content delete --permanently <key>`.

**What changes.** A time after an item has left the bin, what is kept of it is erased, by the function `1036` made (`eraseItems`). Its name stays, as `1036` decided. An undo of the change after that brings back the rest, and says which items it couldn't.

## Plan

Not planned yet. It is the timer of `1152` once more, over what has left the bin, calling `eraseItems`; with `crombolo upgrade check` saying what the first run will erase.

**To be decided:**

- How long, and whether a site can change it or turn it off.
- Whether it is on for a site that says nothing. It takes away the undo of an old deletion.
- Whether what was deleted before the upgrade counts from the upgrade, as the bin's days do (`1152`).
- Whether media's files keep a time of their own or take this one.
- Whether it reaches sites the deletion was carried to, or each erases by its own time, as each bin goes by its own days.

## Acceptance criteria

- [ ] A test shows each first.
- [ ] What is kept of an item is erased once its time after leaving the bin has passed, for pages, the Library and media, on SQLite and Postgres, and by one server where several run.
- [ ] Undoing the change afterwards brings back the other items and names the ones erased. The item's name stays in *Changes* and the audit log.
- [ ] The time, the default and what was deleted before the upgrade are as the maintainer decides. `crombolo upgrade check` says what will be erased and when.
- [ ] `crombolo health`, or a command of its own, says how many items wait to be erased and when the next goes. `crombolo content delete --permanently` still erases one at once.
- [ ] The erasing joins the pairs and sequences of `938` as a step of time passing, where the bin's days are.
- [ ] `docs/changes.md`, the guide on deleting, and the release notes, with the upgrade note.
