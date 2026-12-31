# 1208 — The random sequences know a later name in Main is kept

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody who renames a media item in Main, I want the name to stand when a workspace that once deleted the item and took the deletion back is published, so that my change isn't lost without a word.

## Context

Found 2026-12-31 by the random sequences, run for three minutes on SQLite while `1152` was built, and not from that story. It has not been traced to a file.

**To see it:** `bun run test:sequences --seed 878932324`.

**The steps, on media:**

1. one workspace: import Item
2. one workspace: delete Item
3. Main: import Item
4. one workspace: undo Item
5. Main: change what step 3 made
6. publish the workspace

**This was read wrongly at first, as a name lost: none was, see Implementation.** It says `published: Imported: name is "Changed 1", not "Imported"`: Main's later name is overwritten by the workspace's, and nothing says so. By the test's rule the name is "Changed 1", or the publish asks.

## Plan

1. The seed kept as a sequence, failing, on SQLite and Postgres.
2. Traced: whether the undo in the workspace takes the item's base from before Main's import, so that Main's later change isn't seen as one.
3. Mended where the base is set, and tried for a page and a Library item as well as media.

No operation is added.

## Acceptance criteria

- [x] The sequence of seed 878932324 is kept and passes on SQLite and Postgres: `tests/support/operation-sequences-kept.ts`, for pages, media and the Library.
- [x] The same steps for a page and for a Library item keep Main's later change, or ask: `tests/imported-in-both.test.ts`, which reads the name after the publish.
- [x] What caused it is written here.
- [x] The release notes: nothing changed for a site, so there is nothing to note.

## Implementation

**No name was lost.** The fault's words say what is there first: "name is "Changed 1", not "Imported"" is that Main has "Changed 1" after the publish, which is Main's later name, where the check expected "Imported". The publish was right and the check was wrong, so nothing in the product changed.

**The cause** is in how the sequences keep what Main had when a workspace first changed an item (`tests/support/operation-sequences.ts`):

- What was imported into Item in the workspace was noted as going along with Item. Undoing Item then forgot it, as if the import were undone too, and Main's later name was taken for the one it began from.
- Once Main has imported the same item, the two are one and what both have alike is what each began from (`1039`). The check couldn't see that for an item deleted in the workspace at that moment, as it had nothing there to compare.

**Mended:** what a workspace made is its own, and undoing what it was made in leaves it. What Main gains while the workspace has it deleted is compared with how it last was there, for when the deletion is undone.

**Tests.** The seed's steps failed for pages and media before the mend and passed for the Library. A second sequence has the same without a deletion. `tests/imported-in-both.test.ts` does the seed's steps for a page and a media item, and a deletion undone for a Library item, and reads the name in Main. These passed as soon as they were written. No operation is added.
