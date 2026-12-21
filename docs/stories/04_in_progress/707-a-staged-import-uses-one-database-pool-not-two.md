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

- [ ] A staged `contentImport` (merge-only, `stage` given) holds no more connections at once
      than an unstaged one. A test counts the pool's connections, or the servers made, during
      both.
- [ ] A host can share one server between the import and its stager, and neither makes
      another.
- [ ] The stager's `close()` closes only what it made.
- [ ] The release notes say how a host passes the server.
