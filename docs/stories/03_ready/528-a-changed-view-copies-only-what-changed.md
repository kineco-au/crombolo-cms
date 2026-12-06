# 528 — A changed view copies only what changed

**Epic:** M — Running at scale · **Priority:** could · **Size:** S
**Depends on:** —

## Story

As someone running a site with a large `components/` tree, I want saving a template to
write only the files that changed, so that a save, a deploy or a synced bucket costs as
much as the change rather than the whole tree.

## Context

A node renders from a copy of the views tree named by its hash
(`packages/render/src/snapshots.ts`, "A changed view, without a restart" in
[`rendering.md`](../../rendering.md)). The copy exists because Bun keeps a module by its
resolved path and never evicts it, so only a new path is read fresh, and the hash covers
the whole tree because a template's behaviour is its import graph.

Today `#materialise` reads, hashes, transforms and writes every file for every new
generation. A save of one template in a tree of 2,000 files, or 20 MB, writes all of it
before the editor's next request renders. The bytes of every unchanged file are already on
disk, in the current generation, and that generation never changes once renamed into place.

This story keeps the layout and what it guarantees, and hard-links each unchanged file
from the current generation in place of reading and writing it again. It does not change
what is imported: every module in a new generation is still read under its new path, so
memory per generation and the generation limit are as they are. Sharing modules between
generations is a larger change, an import graph with a path per module, and not this
story.

## Decisions

- **Unchanged files are not read (decided 2026-12-07).** A file whose key, size and mtime
  match the current generation's is neither read nor transformed: its hash and its
  transform's outputs come from the current generation. The generation's name is
  therefore a hash of each file's key and hash, not of the bytes in one stream.
  - Every generation name changes once, at the first start after upgrading.
  - In a rolling upgrade, old and new nodes name the same tree differently. The name a
    `components` instruction carries is only a hint for when to stop checking eagerly
    (`announce`), so a node renders the right views either way and at worst checks
    eagerly for the rest of the window (20 s).
  - Rejected: reading and hashing every file as today and linking only the writes. Names
    stay as they are, but a save still reads up to 20 MB and runs every transform.
- **The manifest is kept in memory (decided 2026-12-07).** The node keeps the list for its
  current generation only, while it runs; the first generation after a start reads every
  file, as today. Trusting size and mtime within a running node is what the gate already
  does. Rejected: a manifest on disk in each generation, which would trust mtimes across
  deploys, where a build that stamps every file with one time can make a changed template
  look unchanged in a cache folder kept across restarts.

## Acceptance criteria

- [ ] **A manifest for the current generation.** The node holds, for each file, its key,
      size, mtime and the hash of its bytes, and what its transform wrote: a client
      module's islands source, a deferred file's `beside`.
  - [ ] A file whose key, size and mtime match it is not read: its hash comes from the
        manifest.
  - [ ] The generation's hash is computed from each file's key and hash, sorted by key, so
        two nodes reading the same tree still name it the same.
  - [ ] Held in memory only: the first generation after a start reads every file.
- [ ] **Unchanged files are linked.** A file unchanged since the current generation is
      hard-linked from it, together with what its transform wrote, and is listed as
      transformed when it was. A changed or new file is read, transformed and written as
      today.
  - [ ] Links come only from the current generation, never from `componentsDir`: an edit in
        place must not reach a generation already serving.
  - [ ] What a generation builds for itself (`.islands/out/`, `react-mount.ts`) is never
        linked.
  - [ ] Where a link cannot be made, the file is copied from the current generation and
        the snapshot carries on; the reason is logged once per node.
- [ ] **Nothing writes into a generation in place.** The islands build (`beforeSwap`) and
      anything else writing beside the views write only new files, so a linked file is
      never changed under an older generation. A test proves a linked file in the old
      generation is untouched after the new one is built.
- [ ] **What holds today still holds:**
  - [ ] a partial generation is renamed into place, never imported half-written;
  - [ ] a tree that moves while it is snapshot is left for the next check;
  - [ ] an unchanged tree makes no generation and a reverted one returns to its hash;
  - [ ] evicting a generation leaves the ones linked from it whole;
  - [ ] the file and byte limits and the generation limit apply as before.
- [ ] **Workspaces too.** A workspace's views (`workspace-views.ts`) take their
      generations the same way, through the same class.
- [ ] **Docs:** "A changed view, without a restart" in `rendering.md` says unchanged files
      are linked, how a generation is named, and what it does not change: memory per
      generation. The release notes say generation names change once on upgrade.
- [ ] **Exit:** on a tree of 2,000 files, saving one template reads and writes one file and
      its transform's outputs, links the rest, and renders the change on the editor's next
      request; the time to take the generation is recorded in the story before and after.

## Plan

1. `snapshots.ts`: a `#manifest` (`Map<key, { size, mtimeMs, hash, outputs }>`) for the
   current generation, replaced when a generation is swapped in (or found already on disk
   under the same hash).
2. `#materialise`, per file: on a manifest match, `linkSync` the file and its listed
   outputs from `#current.dir` into the partial directory; otherwise read, hash, transform
   and write as today, recording the outputs. The generation hash is a sha256 over
   `key\0fileHash\n`, in the walk's sorted order.
3. A link failure (`EXDEV`, `EPERM`, a filesystem without links) falls back to
   `copyFileSync` from the current generation, reported once through `onProblem`.
4. `sameTree` after the copy is unchanged; a matched file that moved is caught there.
5. Tests in `tests/view-snapshots.test.ts`:
   unchanged files share an inode with the previous generation; a changed file does not;
   a client module's stub and islands source are linked when unchanged; evicting the older
   generation leaves the new one whole; the islands build leaves the older generation's
   files untouched; a first generation after a new `ViewSnapshots` reads everything; a
   link failure copies.
6. Measure: a script in the scratchpad builds a 2,000-file tree and times a one-file save
   before and after; both numbers go in this story.

## Out of scope

- Sharing modules between generations, or raising the generation limit: a path per module,
  named from its own bytes and its imports.
- Rendering from a worker replaced on save.
- Copy-on-write clones (`clonefile`, `FICLONE`): a link is enough while generations never
  change, and the copy fallback covers a filesystem without links.
- Building only the changed islands: `buildIslands` still bundles every client module for
  each generation.
