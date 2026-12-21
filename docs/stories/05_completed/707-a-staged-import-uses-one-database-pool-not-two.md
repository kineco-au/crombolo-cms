# 707 — A staged import uses one database pool, not two

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** —
**Depends on:** 695, 700

## Story

As a host running imports through `importStager` on a site whose Main takes changes only by a
merge, I want a staged import to hold one set of database connections, so that an import fits
within a site's connection limit as it did before staging.

## Context

Found by another session while running 0.106.0 on a host with `mainMergeOnly` set.

- `contentImport` (`packages/cli/src/operations/commands.ts`) opens its own database with
  `bootstrapDatabase(config)`.
- `importStager(config).stage` (`packages/cli/src/operations/import-stager.ts`, story 700) makes
  a whole `createServer({ ...config, role: 'web' })` beside it to stage through. Each has the
  fixed pool of 5 connections.
- So a staged import holds two pools where an unstaged one held one. A host that caps a site's
  database role by its nodes' pools (two nodes, doubled for a rolling deploy, plus a margin)
  refuses the second of two imports running at once with `too many connections for role …`, and
  that import fails part-way.
- `ImportStagerOptions.server` lets a host pass a server in. But `contentImport` takes no
  server, so the two pools can't be shared from outside.

## Decision

Both (maintainer, 2026-12-21):

- **`contentImport` takes an optional `server`.** Given one, it does everything on that server's
  database and opens none of its own, and the stager uses the same server.
- **Given only a stager,** `contentImport` borrows the stager's server, which the stager then
  makes up front, rather than on the first import it has to stage. Hosts change nothing and
  still get one pool.
- A host that already has a server passes it to both. The command line does the same where
  it imports under merge-only.

Either way a staged import holds one pool, and `close()` still closes only what was made.

## Acceptance criteria

- [x] A staged `contentImport` (merge-only, `stage` given) holds no more connections at once
      than an unstaged one. A test counts the pool's connections, or the servers made, during
      both.
- [x] A host can share one server between the import and its stager, and neither makes
      another.
- [x] The stager's `close()` closes only what it made.
- [x] The release notes say how a host passes the server.

## Implementation

- `contentImport` (`packages/cli/src/operations/commands.ts`) takes `server` on its input
  (`ContentImportInput & { server?: ServerHandle }`). Given one it runs `installBundleContent` on
  `server.db`, opens no database and closes nothing, and hands the server to the stager.
- `importStager` (`packages/cli/src/operations/import-stager.ts`) stages through the server it
  was given, one lent by the import, or one it makes, in that order, and gains `server()`, which
  returns that server, making it now if it has none. `close()` closes only the one it made.
- The import finds the stager behind `stage: stager.stage` through a `WeakMap` in
  `packages/cli/src/operations/stager-server.ts`, not exported, so hosts change nothing.
- Given only a stager, `contentImport` asks it to make its server up front under merge-only
  (not for a site's first content), where the import is staged. Off merge-only it borrows a
  server only where the stager already holds one: making a whole server for an import that may
  never be staged would cost every unstaged import a server boot.
- The command line's `site import` and `site apply` pass `stager.server()` to the import under
  merge-only (`sharedServer` in `packages/cli/src/support/import-staging.ts`).
- Tests in `tests/import-merge.test.ts`, both databases: the databases held at once (counting
  `connect` from `@crombolo/data` and their `close`) during a staged import are no more than an
  unstaged one's (one); a host sharing its server with the import and the stager opens none and
  its server is not closed; the stager's `close()` closes the server it made and not one it was
  given.
- No migration.
