# 1093 — Moving, ordering, binning and deleting are written once for all three trees

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.118.0
**Depends on:** 1092

## Story

As a developer, I want one piece of code to move, order, bin, restore, delete and copy a page, a media item or a Library item, so that a fix reaches all three.

## Context

Part 2 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). `1092` lists what the three do differently and which differences are meant. This story makes the rest one.

Each kind keeps what is its own: a page its addresses and redirects, whether it is live, who may see it and its schedules; a media item its files, and their thirty days after a deletion; the Library its folders.

It can be built before or after `1088`. After it, the one set of operations asks the module of `1088` for an item's place, in one place and not three.

## Acceptance criteria

- [ ] Moving, ordering, binning, restoring, deleting, deleting from the bin, emptying the bin and copying are one set of operations that is told the kind. A test fails where `operations.ts`, `media-operations.ts` or `element-operations.ts` writes one of them itself.
- [ ] They raise one shape of event and write the log through one function. Each event that `1092` lists as supported keeps its name and shape: `bun run generate` changes nothing in the supported API.
- [ ] Each difference `1092` marked as an accident is gone, as it was decided. One that people can see is in the release notes.
- [ ] The pairs and the kept sequences of `938` and `1049` pass unchanged on SQLite and Postgres, and a random run of twenty minutes on each finds nothing.
- [ ] The commands that do these (`crombolo content`, `media`, `library` and `recycle-bin`) answer as before: their tests pass unchanged.
- [ ] The large benchmark of `945` is no slower than `951` would notice.
- [ ] The three files are shorter together than at 0.117.0, with the figures here.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
