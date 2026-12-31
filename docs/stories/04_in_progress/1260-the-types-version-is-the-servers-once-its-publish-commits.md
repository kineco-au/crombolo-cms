# 1260 — The types' version is the server's once its publish commits

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1098

## Story

As someone who runs a site, I want a server to say which types it has only once the database has them, so that what it says, and the pages it draws, are never of a publish that didn't happen.

## Context

Each server keeps the version of the types it runs (`nodeState`). A server behind the database refuses changes, and says so on `/health`. A publish or an undo that changes types raises the version. It set the server's own **inside its transaction**, as its own page writes would be refused otherwise, and put it back where it failed.

A request answered in between found the new version while the database still had the old one:

- `/health` named the new version.
- Pages read then were taken for ones of the new types (`definitions`), and held the old. Where the publish failed, `/health` went on saying that the server was catching up until its next change.

On Postgres requests are answered during every publish, so this was so on any site there. On SQLite it needs the publish to wait for something. `1257` lets requests in during a long one, so it depends on this.

**Decided by the coordinator of the release, 2026-12-31:** a story of its own. Only the publish itself sees the new version until the commit, everybody else the old one, and the server's own changes once it has committed.

## Acceptance criteria

- [ ] During a publish that changes a type, `/health` and the pages read say the version from before, and still do after the publish fails. The test fails first, on both databases.
- [ ] The same for an undo.
- [ ] A page saved beside the publish is saved, not refused as if the server were behind.
- [ ] What the publish itself runs sees the new version, and a request that arrives meanwhile never does: shown for a timer, for work after an await, and for one begun outside.
- [ ] Every reader and writer of the version, and each settings file's own `apply`, is read and listed here.
- [ ] The tests of types, definitions and publishing pass on both databases, with the pairs of `938` for types in a workspace, and `test:stops` for five minutes on each.
- [ ] The release notes say it.
