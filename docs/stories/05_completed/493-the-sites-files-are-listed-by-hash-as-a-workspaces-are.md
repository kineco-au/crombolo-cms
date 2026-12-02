# 493 — The site's files are listed by hash, as a workspace's are

**Epic:** K — Moving content · **Priority:** should · **Size:** L
**Depends on:** 376, 381

## Story

As someone who looks at, moves or undoes changes to a site, I want every definition,
template, stylesheet and script the site holds to have a recorded version from the day
the site was set up, so that any change shows what each file was and became, whoever or
whatever wrote it.

## Context

A file's text is kept once by its hash (`file_blob`), and two things point at it today:

- **A workspace's copy** (story 376): `workspace_file` lists each path and hash, taken
  when the workspace opens by copying every file in.
- **A change's items** (story 381): `change_item` holds a before hash and an after hash
  for each file a merge, a direct edit or a revert touched.

The live site (Shared) has no such list. Its files are on disk (or, for definitions, in
the schema store), and a file has a recorded version only if a workspace was open while
it existed or a recorded change touched it. So:

- A bundle import writes types, components, stylesheets, scripts and the dictionary and
  records none of them: its change holds pages and no files (story 492).
- A file changed outside the server (a deploy's new image, an edit in a checkout) has no
  record: the next change to it shows a "before" nobody saw arrive.
- Every writer has to capture "before" for itself, and one that forgets leaves a hole.

## The design

The model is git's. The files on disk are the working tree: the site runs from them and
the back office opens and saves them in Shared. The database is the object store: every
version by hash, never shown as files. What is new is the index.

- **Shared has a list.** Each file a workspace copies (definitions, components,
  stylesheets, scripts, the dictionary) is listed for Shared as its path and current
  hash, with the text in `file_blob`. Media, the site's own code and `public/` are not
  files in this sense and stay out, as they do for a workspace.
- **Disk stays the truth.** Nothing is rendered or shown in Shared from the list. It is
  a record beside the files.
- **Every recorded change keeps the list:** a merge, a direct edit, a revert, a bundle
  import and its revert each leave the list at what they wrote.
- **Each change points at the whole list as it left it,** kept once and shared by every
  change that left the same one.
- **A change made outside the server is picked up at start-up.** The site hashes its
  files; each one that differs from the list is recorded in a change of its own kind
  (`outside`), named for what it is ("Changed outside the back office"), with its text
  before and after. The disk wins. A server on older files than the database records
  nothing. On a site's first start with this story, the whole
  list is taken with no change recorded.
- **A workspace opens from the list** and copies nothing: its base for each file is
  Shared's hash then.
- **The dictionary** is rows on the live site. Its entry in the list is the rows written
  as a workspace's file holds them, updated by whatever writes the rows.

## Decided when planned (2026-12-02)

- **Several servers: the schema sync's own gate.** The start-up check runs under the
  schema lock and follows the sync's verdict (`docs/schema-as-code.md`, "Four rules"): a
  server whose schema version is at least the database's records what differs on its
  disk; one on older files records nothing and leaves the list alone. Known gap: a
  rollout that changes templates without a schema version bump, where an old server
  restarts midway, records the old files and the new server records them back. Two true
  changes, and it settles once every server runs the new image.
- **A tree per change, shared when equal.** The whole list (every path and hash) is kept
  once under a hash of its contents, and each change points at the tree it left. A
  change that touches no file points at the tree before it. `change_item` stays as it
  is, for what a change touched.
- **Development is no different.** At each start, whatever differs is one change. A save
  while the site runs is not recorded as it happens: the next start picks it up, or
  whatever writes next does, since every writer and every export checks the list first.
- **The text stays in the database** (`file_blob`). A store of its own was considered
  and left for a story of its own, if text outgrows the database or binaries are let in.
- **What is listed is what a workspace copies today,** by the same rule (`filesOfArea`,
  `workspace-schema.ts`): definitions, `.tsx` and `.ts` under components, `.css` under
  stylesheets, `.js` under scripts, each up to 1 MB, and the dictionary. Any other file
  in those folders, a binary among them, is not listed, as a workspace does not copy it.
- **The list is its own tables,** not `workspace_file` with no workspace: that table's
  key and its base hash mean something else.

## Plan

1. **Migration** (`packages/data/src/schema`, release named for the one it ships in,
   undone in every test rewind): `site_file` (path, hash) for the list now;
   `file_tree` (hash) and `file_tree_entry` (tree hash, path, file hash); and
   `tree_hash` on `content_transfer_run`. A tree's hash is the SHA-256 of its sorted
   `path` and `hash` lines.
2. **`SiteFileRepository`** (`packages/data/src/repositories`): the list now; `set(path,
   text | null)`; `tree()` which stores the list as a tree if it is new and returns its
   hash; `at(treeHash)`. It shares `file_blob`'s put with the two repositories that have
   their own copy today.
3. **The one path, at the choke point that exists.** Every recorded file change already
   goes through `ChangeRepository.item` or `recordEdit` (a merge's items, a direct edit
   of a type, a file, the languages or the dictionary, a revert's). There, an item of
   kind `definition` or `file` sets the list to its `after`, and the run's `tree_hash`
   is stamped when the change is applied or closed. No call site changes.
4. **Reconcile** (`packages/server/src`, beside `workspace-schema.ts`): hashes what
   `copiedNow()` reads with the dictionary's lines, compares with the list, and returns
   each difference with its text before (from the list's blob) and after. Given a run,
   it records them as that run's items; given none, it opens a change of kind `outside`
   named "Changed outside the back office", made by the server's node id.
5. **Start-up:** after the schema sync, under its lock, when the sync's report is
   applied or already-applied (not `skipped-older`, not refused). An empty list is
   filled and nothing is recorded. `crombolo types sync`, the deploy step, does the same.
6. **A bundle import and its revert** call reconcile with their run after the swap
   (`installBundleContentAs` and `revertSections`, `bundle-install.ts`), which is what
   gives a bundle's change its files (story 492). An extension's install goes the same
   way, as it is a bundle.
7. **Before reading the list for a "before":** a merge, an export of changes
   (`exportChange`, `exportSince`, `stageSite`'s base) and a workspace opening reconcile
   first when the disk differs, so a save made while the site ran is recorded as outside
   and never folded into someone else's change.
8. **A workspace opens from the list:** `snapshot` takes the list's paths and hashes in
   one statement, with no file read or blob written.
9. **`outside` is a kind of change** (`ChangeSource`): listed and shown as any other,
   exported and moved as an edit is, and reverted as an edit is (the file is written
   back and that is a recorded change).
10. **Tests:** the list after a first start; each writer leaves the list at the disk's
    hash; a file changed, added and removed while stopped; nothing recorded when nothing
    changed; a server on older files records nothing; a tree shared by two page-only
    changes and new after a file change; a workspace's base; the dictionary; the
    migration's rewind. The remote conformance suite lists a change of kind `outside`.
11. **Docs:** `docs/changes.md` (the list, the tree, what keeps them, the outside kind),
    `docs/schema-as-code.md` (the start-up step and its gate), `docs/remote-protocol.md`
    (the kind), release notes with the migration.

## To confirm when built

- That every writer of a listed file does reach `ChangeRepository`: the command line's
  writers that run with the server stopped (`content new`, `dictionary import`,
  `types` commands) are the likely exceptions, and are caught at the next start as
  outside. Decide for each whether that is right or it should record under its own name.
- A change open for ten minutes (a person's direct edits) takes its tree when it closes.
- The cost of hashing every file at each start on a large site; skip by size and
  modified time only if it is measurable.

## Not in this story

- Rebuilding the site's files as they stood at a given change. The list makes it
  possible; a revert stays what it is.
- Making the database the truth and the disk a copy.

## Acceptance criteria

- [x] After a site's first start with this story, every file a workspace would copy is
      listed for Shared with its hash, and no change is recorded for it.
- [x] A merge, a direct edit, a revert and a bundle import each leave the list holding
      the hash of what is on disk, and their change shows each file before and after.
- [x] A file changed on disk while the server is stopped is recorded at the next start
      as a change made outside the back office, with its text before and after, and a
      file added or removed that way is recorded as such.
- [x] A start with nothing changed on disk records nothing. A server whose files are
      older than the database's schema records nothing: built, not covered by a test.
- [x] Each change names the whole list as it left it; two changes that touched no file
      name the same one.
- [x] A file saved while the site runs is recorded as changed outside before the next
      merge, import or export reads it, not as part of that change.
- [x] A workspace opens with each file's base as Shared's hash then, and its merge
      behaves as before.
- [x] A change to the dictionary's rows updates its entry in the list.
- [x] A migration adds what the list needs, named for the release it ships in, and every
      test rewind undoes it.
- [x] `docs/changes.md` says what the list is, what keeps it and what a change made
      outside is.

## What was built (2026-12-02)

- **Migration 116** (`packages/data/src/schema/site-files.ts`, release 0.92.0):
  `site_file`, `site_file_state` (the list has been taken, and its tree), `file_tree`,
  `file_tree_entry`, and `tree_hash` on `content_transfer_run`. Undone in every rewind.
- **`SiteFileRepository`** (`packages/data/src/repositories/site-files.ts`): the list,
  taking it, setting files, trees and the tree a change left. `isListedSiteFile` is the
  rule for what is listed.
- **The choke point** (`ChangeRepository.item` and `recordEdit`): a listed file's item
  sets the list and names the tree on its change; `begin` names the current tree. No
  call site changed.
- **Reconcile** (`packages/server/src/site-files.ts`): at start-up (`server.ts`), after
  the command line's schema sync (`applySchema`), before and after a bundle's import and
  its revert (`bundle-install.ts`; `revertSections` takes the reverting run), before a
  merge (`node-operations.ts`), before `exportChange`, `exportSince` and `stageSite`, and
  as a workspace opens. `siteFileSourceFor` reads the files for a command with no server.
- **A workspace opens from the list** (`snapshotListed`), the dictionary left out as
  before; a site that keeps no list yet copies as it did.
- **`outside`** is a `ChangeSource`. It reverts as an edit does.
- **Kept texts:** the clean-up a closed workspace runs now keeps what the site's list and
  the trees name.
- **Tests** (`tests/changes.test.ts`, "story 493"): the first start; a file changed,
  added and removed while stopped, and nothing recorded the second time; a direct edit
  and a merge leaving the list at the disk; a save on disk kept out of a merge's change;
  a workspace's copy; shared and distinct trees.
- **Docs:** `docs/changes.md`, `docs/schema-as-code.md`, release notes with the migration.

## Not as planned

- **The version is 0.92.0 on the branch:** a migration names the release it ships in,
  and the suite refuses one later than the package's version.
- **No test for a server on older files.** The gate is `compatibilityMode` at start-up;
  a test needs two servers on one database.
- **The conformance suite was not changed:** it reads a remote's changes without
  holding them to a list of kinds.
- **An item's kind is not what marks a file.** Recorded files are `file-added`,
  `file-changed` and `file-removed`; the list goes by the path.
- **Start-up cost was not measured** on a large site.
- A bundle's files are recorded here already, by the reconcile after its swap; story
  492 keeps the rest.
