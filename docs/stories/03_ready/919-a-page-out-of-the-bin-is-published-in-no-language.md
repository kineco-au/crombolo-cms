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

- [ ] Tests show each first: the state said after a restore, and one language published taking another live, for a page, one below it, and a Library item. Media is tried too.
- [ ] After a restore every language is a draft, and publishing one publishes that one alone.
- [ ] Undoing a delete, or the publish that deleted, still puts back exactly the languages that were live. So does restoring in a change sent to another site.
- [ ] Deleted by a workspace's publish, by hand in Main, or by `crombolo content delete`: all the same.
- [ ] Pages restored in an earlier release, and not published since, are put right at the upgrade (migration 178), and nothing that is live is taken down. One already
      published again in one language can't be told from one published in all, so the release notes say how to find it.
- [ ] No new command. Tests on SQLite and Postgres, and release notes.
