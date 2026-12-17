# 620 — Later releases read what 1.0 wrote

**Epic:** B — Packaging and upgrades · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 277, 618, 619

## Story

As someone with a site, a bundle or a backup made by 1.0, I want every later 1.x to take it, so that
a file I kept is still worth something.

## Context

Read 2026-12-16:

- **Formats have been dropped freely.** 0.93 refused bundles and changes made by 0.92 and earlier,
  and 0.94 refused packages with the folders before it. The oldest bundle read is the newest written:
  both are 10 (`OLDEST_BUNDLE_FORMAT_VERSION`, `packages/transfer/src/model.ts`). Changes are at 2
  (`change-bundle.ts`).
- **The docs disagree.** `docs/bundles.md` says format 10 is the oldest read, then that a later
  release reads every earlier format, then that every bundle says 7 and 5 and 6 still load.
  `docs/content-transfer.md` also says 7.
- **Upgrades are tested beside the releases just before** (story `601`), which does not cover a file
  kept for a year.

It waits for `277`, which changes how block values are saved, and for `619`, so that what is kept is
what 1.0 really writes.

## Plan

1. **Fixtures made by the release itself** and kept in the repository: a small site's files, its
   whole-site export, an extension, a site bundle, a change, a members and a users file, and a
   database on SQLite and as a Postgres dump. Between them they hold each kind of value an editor
   can save.
2. **A test for each,** run on every push: it is read, applied, and what comes out is compared with
   what went in.
3. **The remote protocol:** recorded requests from 1.0's command line, answered by the current
   server.
4. **A fixture is never edited or made again.** A later minor that adds something to a format adds a
   set of its own.
5. **The docs** say one thing about which formats are read.

**No CLI command:** reading each already has one.

## Acceptance criteria

- [ ] Each kind of file above, made by the candidate for 1.0, is in the repository with how it was
      made.
- [ ] A test fails if any is refused or loses a value, on both databases.
- [ ] A test fails if a fixture changes, or if `OLDEST_BUNDLE_FORMAT_VERSION` rises within 1.x.
- [ ] 1.0's command line works against the current server for what `docs/remote-protocol.md`
      promises.
- [ ] `docs/bundles.md`, `docs/content-transfer.md` and `docs/changes.md` agree with the code.
- [ ] The fixtures hold nothing of a real person's.
