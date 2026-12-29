# 1036 — What is deleted for good can be brought back for 30 days

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L
**Depends on:** 943

## Story

As an administrator, I want what was deleted for good kept for a while, so that a mistake or a fault costs a restore and not the content.

## Context

Asked for by the maintainer, 2026-12-29, after the stability release 0.117.0: most of its faults were found by reading the code or by people who host Crombolo, and not by a test. No release is set for it yet.

`943` keeps the files of media deleted by hand for 30 days, by a setting. Pages, Library items, what an emptied bin held and what a publish or an undo deletes are gone at once.

**Decided by the maintainer, 2026-12-29:** it covers only what a person deletes for good, by emptying the recycle bin or deleting an item from it or by itself. What a publish, an undo or an import deletes goes at once, as today.

Something that has to go at once, such as a person’s details on their request, is a choice as it is deleted: the confirmation offers to delete it without keeping it, to those with the right. What is kept already goes when its days are over, or when the setting is made shorter. Backups made before still hold it, which the guide says.

**For the maintainer to decide:**

- where it is brought back from: *Changes*, the recycle bin, or a command alone. A new screen needs a design board.

## Acceptance criteria

- [ ] A page, a Library item or a media item that a person deletes for good, alone or with the bin, is kept whole for the days of a setting, 30 unless set: its versions, languages, rules, times and what was below it.
- [ ] It is brought back where it was, or told why not, by `crombolo recycle-bin restore-deleted <id>` and by the place decided, with `crombolo recycle-bin deleted` to list them, each with `--profile` and `-o json`.
- [ ] The confirmation of a deletion for good offers, unticked, to delete it at once, to those with the right, and so does the command with a flag of its own. Nothing of it is left, its files included. The audit log says who did it and when, and not what it held.
- [ ] A shorter setting takes effect on what is kept already.
- [ ] What is kept is counted in `crombolo health`, and gone after its days.
- [ ] The operations are in the pairs and sequences of `938`: delete, then bring back, leaves what was there.
- [ ] Tests on SQLite and Postgres, the docs and release notes.
