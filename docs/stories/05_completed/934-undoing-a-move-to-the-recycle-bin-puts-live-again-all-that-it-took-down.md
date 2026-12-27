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

- [x] Tests first. A branch moved to the bin, by hand in Main and by a workspace's publish, and undone in Main and in a workspace: each item below is served as it
      was, by language, with a newer draft beside it. The same once the bin is emptied. Pages, media, and a Library item.
- [x] The rights are asked of each. Each item's access rule holds as in `931`.
- [x] A page restored from the bin by hand stays a draft (`919`).
- [x] A page deleted for good from inside a branch in the bin is kept on the change that moved it there, and comes back with it.
- [x] A change from before this release does as before, and says that those below are drafts.
- [x] A move to the bin from before this release, undone while the page is in it: where a rule on the page, or above where it goes back to, was changed since, it is a
      draft, and that is said.
- [x] A move that came from another site is undone there the same way.
- [x] `crombolo revert` does and says the same. No new command. SQLite and Postgres, docs, and release notes with an upgrading note.

## Implementation

`docs/changes.md`, "Below what went to the recycle bin" and "Who may see what comes back".

- **What is kept.** `binnedBelow` (`packages/data/src/repositories/removed-below.ts`) names each item below, before the move, in an item of the change with the class `binned`. A move by hand
  (`operations.ts`, `content-events.ts`), a workspace's publish (`workspace-merge-run.ts`), a replaced site (`site-replace.ts`) and an undo that moves something to the bin all keep it.
- **The undo.** `comesOut` (`change-undo.ts`) reads each as a page of the undo, so the rights, the rules and what is said are asked of it as of any. `serveAgain` (`documents.ts`)
  puts live the versions that were, many at a time. `revertRun` does the same for `crombolo site revert`.
- **Deleted in the bin.** `keepBelowInBin` (`deleted-from-bin.ts`) finds the change by the item of the bin's own that the deleted one is below.
- **Old moves.** `limitsSince` (`limits-since.ts`) reads the audit log and later changes for a rule changed since.

## Choices

- An undo of an old move whose audit log no longer goes back to it is a draft: nothing kept can tell that there was never a rule.
- A media file has no draft, so an old one whose rule may have changed is closed to visitors, as `931` does.
- What the open change had also saved below is not undone with the move: it comes back as it was when it was moved.
- A workspace holds no draft on top of what is live, so publishing the undo asks about the drafts in Main, and `notBack` names them, as before.

## Found on the way

- A page moved to the bin by hand and deleted for good there came back without its fields: its change read it on the definitions a site starts with, not those it has now. Fixed.
- In a workspace, a page made beneath one that the workspace takes out of the bin was refused. It is made there, and published with it.

## Measured

2,000 pages below the one moved. SQLite: move 60 ms, preview 125 ms, undo in Main 0.3 s, put in a workspace 2.4 s and published 0.7 s. Postgres: 0.2 s, 1.8 s, 4 s, 13 s and 8.6 s.
