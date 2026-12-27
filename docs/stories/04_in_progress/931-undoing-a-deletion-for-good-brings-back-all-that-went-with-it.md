# 931 — Undoing a deletion for good brings back all that went with it

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** 895, 926

## Story

As someone who undoes a deletion, I want everything that was below what was deleted to come back with it,
so that undoing it leaves the site as it was.

## Context

Found by `926`: a page deleted for good by a workspace's publish came back on its own when the publish was undone, and the pages below it were lost, unsaid.
A change kept only the item at the top. A Library item deleted straight in Main makes no change at all, which is `930`'s.

## Acceptance criteria

- [x] Tests first. A page, and a media folder, with items two levels below, deleted for good: by a workspace's publish; straight in Main from outside the
      bin, from the bin, and by emptying it, as far as each is a change today; by an import or `site apply` that deletes. The undo, in Main and in a
      workspace, brings every item back under its own key, in its place and order, live or a draft as each was, in each language, with a newer draft beside,
      and with its template and file.
- [x] What was in the bin by itself, or has since been made again elsewhere under its key, is left and said.
- [x] Someone who may not open or restore one of them is refused the undo, as for one item today, naming only what they may see.
- [x] A change from before this release kept the top item alone: its undo does as before, and says that what was below doesn't come back.
- [x] The change says how many it holds. 2,000 pages are tried, and the publish and the size of the change measured. An item whose file is gone isn't made
      without it, and the undo says so.
- [x] A change sent to, or received from, a site of 0.115.0 still works.
- [x] Nothing comes back open to more people than before: each item's own access rule is kept, and set in the transaction that brings it back, in Main and in a
      workspace. Where the rule can't be as it was, or stood on a page above that isn't there or lets more in, the page is a draft, and that is said.
- [x] A change from before this release can't say whether there was a rule: the page comes back as a draft, and that is said.
- [x] The same of the undo of a move to the bin, a restore by hand, a deletion undone on a site that received it, and `crombolo site revert`. Kept rules are in
      no answer and no bundle.
- [x] Hostnames come back where no other page has them since; one taken is said. A schedule doesn't, and is said.
- [x] `crombolo revert` does and says the same. No new command. SQLite and Postgres, docs, and release notes with an upgrading note.

## Implementation

[What was below it](../../changes.md#what-was-below-it-story-931) is how it works. `tests/undo-deletion-whole-branch.test.ts` tries five ways of deleting,
undone in Main and in a workspace, for pages and media folders; `-cli` does `crombolo revert` in a folder and hosted; `change-transfer.test.ts` a deletion
sent to another site.

- **No migration.** What was below is kept as items of the change that have no row of their own, told apart by their class.
- **An import or `site apply` deletes nothing for good:** it moves to the recycle bin. What was below is kept as that bin is emptied.
- **What the same change had done below** (an edit or a move in the workspace, or a draft saved in Main just before) made the undo
  refuse before. Its row is dropped, as its versions are gone, and the item comes back as it was before the publish.
- **The undo writes its pages together,** as a publish does: 2,000 took 20 s on Postgres one by one, and take 8.

**Choices taken** where nothing said what should happen:

- Pages deleted from the bin come back below the top one as drafts, since the bin takes a whole branch down and undoing a move there before the bin is
  emptied leaves them so too.
- One made again elsewhere is left, and what was below it comes back beneath it there.
- An undo that would bring nothing back, as of one picture whose file is gone, is refused.
- Of several workspaces published together, an item one edits and another deletes with what is above it comes back as the first left it.
- Someone who may not open one of them is refused with *It holds something you may not open.*

- A rule naming a group or member deleted since is put back naming it, so it lets nobody else in, as `914` has it. The page is live.
- A rule that has become narrower above the page doesn't hold it back.
- A file has no draft: it takes the rule that covered it as its own, or is closed to visitors where the change doesn't say.
- Undone in a workspace, hostnames don't come back, as a workspace holds none; it says which.
- A move to the bin recorded before this release, undone while the page is still in it, brings the page out live as before: the rule on it is still there.

[Who may see what comes back](../../changes.md#who-may-see-what-comes-back) is how it works; `tests/undo-keeps-who-may-see.test.ts` tries it.
