# 919 — A page out of the recycle bin is published in no language (0.116.0)

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** —

## Story

As an editor, I want a page I take out of the recycle bin to be a draft in every language, so that nothing I haven't looked at goes back on the site.

## Context

Reported on 0.115.0 by people who host Crombolo, and confirmed in the code, 2026-12-27.

Moving a page to the bin clears the page's own published mark and leaves each language's (`moveToRecycleBin`, `packages/data/src/repositories/documents.ts`; unpublishing clears both). `restore`
clears neither. So a page in several languages comes back saying *Published*, with its old date, while visitors get a 404. A page without languages is right.

**Worse, by reading:** publishing one language of it then makes the page live, and every language still marked goes live with it, unasked. A shared
field published in every live language (`899`) reads the same marks. The pages below it in the bin are the same, and so are Library items; media is to be checked.

`#servedLanguages` says the bin leaves the marks and lets the page's own decide, so undoing a delete, and what a change records, read them: they must still put back what was live.

## Acceptance criteria

- [x] Tests show each first: the state said after a restore, and one language published taking another live, for a page, one below it, and a Library item. Media is tried too.
- [x] After a restore every language is a draft, and publishing one publishes that one alone.
- [x] Undoing a delete, or the publish that deleted, still puts back exactly the languages that were live. So does restoring in a change sent to another site.
- [x] Deleted by a workspace's publish, by hand in Main, or by `crombolo content delete`: all the same.
- [x] Pages restored in an earlier release, and not published since, are put right at the upgrade (migration 178), and nothing that is live is taken down. One already
      published again in one language can't be told from one published in all, so the release notes say how to find it.
- [x] No new command. Tests on SQLite and Postgres, and release notes.

## Implementation

`tests/out-of-the-recycle-bin.test.ts` failed 14 of 17 before the change, for a page, one below it and a Library item: said to be *Published* after a restore, and one language
published taking the other live. Undoing a delete was right already, and so was media, which is published in no language.

- **Both ways.** `languagesDown` (`packages/data/src/repositories/languages-down.ts`) clears each language of the branch as it goes into the bin, and again as it comes out: by a restore, by a
  move, from a workspace's publish, or with a Library folder. The second is for what an earlier release or an older server beside this one binned.
- **Undo.** It reads what was live from the change, kept before the move, and publishes that. A change sent to another site carries the same.
- **Migration 178** clears the languages of an item that is not live itself, in the bin or out of it. A workspace that began on such an item copied the marks, and would
  have put the languages back when published, so its copies are cleared too, all but what was published in the workspace itself.
- A Library item deleted by hand in Main is not kept as a change, so there is no undo of one. Nor was there before.
