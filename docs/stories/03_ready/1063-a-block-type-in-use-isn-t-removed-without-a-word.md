# 1063 — A block type in use isn't removed without a word

**Epic:** T — Types and templates · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 1026

## Story

As an editor, I want a block type my pages use to be kept, or its removal to say what it takes, so that part of a live page doesn't vanish.

## Context

Read in the code and seen in a test by the builder of `1041`, 2026-12-29: a sync removed a type whose block a binned page held.

Deleting a type in *Settings* asks for the items made of it and for the pages holding blocks of it (`itemsWithBlocksOf`, `packages/server/src/type-uses.ts`). A sync of the site's files (`packages/schema/src/sync.ts`) and a workspace's publish (`packages/server/src/workspace-schema.ts`) ask only for the items made of it (`itemsStaying`). So a type used only in blocks goes by those two with nothing said, while live pages hold blocks of it. The values are kept, and are there again once the type is back.

**To decide, by the maintainer:** what a sync and a publish do about it. Until then nothing is built.

- **A. Refuse, as they do for a type with items of its own,** with the same `--force-retire-types` for a sync. The three ways then answer alike. A deployment that removes a block type still in use stops until it is forced or the blocks are gone.
- **B. Go on, and say so:** the publish and `crombolo upgrade check` list the pages. Nothing stops that didn't before.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] The maintainer has chosen between A and B, and it is written here.
- [ ] A sync, a workspace's publish and *Settings* answer as decided, naming the pages, with those a person may not open only counted.
- [ ] A page in the recycle bin that holds such a block is treated as `1026` treats an item of a deleted type, or the docs say why not.
- [ ] The removal of a block type in use joins the pairs and sequences of 938.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
