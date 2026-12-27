# 934 — Undoing a move to the recycle bin puts live again all that it took down

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 919, 931

## Story

As someone who undoes a move to the recycle bin, I want every page it took down to be live again as it was,
so that undoing it leaves the site as visitors had it.

## Context

Found by `931`: the bin takes a whole branch down, and the undo put the page at the top live again and left all below it as drafts, unsaid. And a page deleted for good
from inside a branch still in the bin was kept by no change, so it was lost, unsaid.

## Acceptance criteria

- [ ] Tests first. A branch moved to the bin, by hand in Main and by a workspace's publish, and undone in Main and in a workspace: each item below is served as it
      was, by language, with a newer draft beside it. The same once the bin is emptied. Pages, media, and a Library item.
- [ ] The rights are asked of each. Each item's access rule holds as in `931`.
- [ ] A page restored from the bin by hand stays a draft (`919`).
- [ ] A page deleted for good from inside a branch in the bin is kept on the change that moved it there, and comes back with it.
- [ ] A change from before this release does as before, and says that those below are drafts.
- [ ] A move to the bin from before this release, undone while the page is in it: where a rule on the page, or above where it goes back to, was changed since, it is a
      draft, and that is said.
- [ ] A move that came from another site is undone there the same way.
- [ ] `crombolo revert` does and says the same. No new command. SQLite and Postgres, docs, and release notes with an upgrading note.
