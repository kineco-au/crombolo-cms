# 564 — Two workspaces merged into one Shared

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** —

## Story

As an editor whose team works in several workspaces at once, I want each workspace's merge
to meet what another merged before it as it meets a change made in Shared directly, so that
merging one never loses, overwrites or half-applies what the other holds.

## Context

The merge's rules ([`workspaces.md`](../../workspaces.md), "Merging") are tested against a
change made in Shared directly. A merge writes Shared through the same paths, so they should
hold for a second workspace too, whose pages began from a Shared older than the first's merge.
Only a few tests run two workspaces against each other: several merged as one (`380`), the
same type made in both (`558`), a type each adds a property to, and staged changes (`436`).
None merges one page edited in two workspaces one after the other.

## Acceptance criteria

Each is a test on both dialects, through the Management API and the workspaces API.

- [x] **One page, different fields:** two workspaces each change a different field of one
      page; merged one after the other, Shared has both changes.
- [x] **One page, one field:** both change the same field differently; the first merges, the
      second is refused naming the field, is answered in the workspace (mine or theirs), and
      merges. Changed to the same value in both, the second merges with nothing to ask.
- [x] **Same-named new pages:** each makes a page of the same name under one parent; both
      merge, and Shared ends with two pages, as two made there directly would be.
- [x] **One merge undoing what the other planned:**
      - the first deletes a page the second edited: the second's merge names it as a page
        Shared deleted, and once accepted its edits are not merged;
      - the first moves a page the second moves elsewhere: the second's move cannot go,
        and dropped, the rest merges;
      - the first edits a page the second deletes: the second's delete cannot go;
      - the first sends to the recycle bin the parent the second made a page under: the
        second's merge is blocked, naming it.
- [x] **The conflict raised by a merge:** the first's merge, changing a field the second
      changed too, raises `Crombolo.WorkspaceConflicted` for the second, naming the page.
- [x] **Two merges at the same moment:** sent together, of different pages, both merge; of
      the same field, one merges and the other is refused, and nothing is half-written.
- [x] **Publish state:** the first takes a page down, the second changes and publishes it;
      the second's merge names the publish as one Shared took down since, and accepted, the
      page is published with its change. Taken down with changes it never published, the
      publish names those too.
- [x] **Media:** the same image's file replaced in both; the first merges, the second is a
      conflict on the file, settled by choosing one, and merges.

## Decided in planning

- Tests in a file of their own (`tests/workspace-merge-two.test.ts`), the media one beside
  the other media merge tests. A test that finds the merge wrong is fixed in the merge.

## Built

- `tests/workspace-merge-two.test.ts`: thirteen tests over HTTP, on both dialects, one for each
  case above (the same field answered both mine and theirs). The media case is in
  `tests/workspace-media.test.ts`, beside the other media merges.
- Every case but one already held. **Fixed:** an unpublish in Shared marked the page
  `edited`, so a merge publishing it again also named `publishes-shared-draft` ("also
  publishes changes made to it in Shared that were not published") when Shared's draft was
  what it last published. The unpublish (`DocumentRepository`) now leaves `edited` as it
  was, saying whether the draft changed since its last publish; everything else reads
  `edited` only while a page is published. A page taken down before this release keeps the
  flag it was given, and names the finding once more.
- [`workspaces.md`](../../workspaces.md), "Merging", says how a workspace merged after another
  meets it.
