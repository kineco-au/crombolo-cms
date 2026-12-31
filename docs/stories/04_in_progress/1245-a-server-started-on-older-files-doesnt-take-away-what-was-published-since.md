# 1245 — A server started on older files doesn’t take away what was published since

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody who hosts a site on more than one server, I want one started from an older image to leave alone what was published since the image was made, so that a template published in the back office isn’t taken away by a restart.

## Context

Found on 2026-12-31 by reading, while `1157` was planned. As a server starts, `reconcileSiteFiles` compares the files on its disk with the list the database keeps (`493`) and records each difference as *Changed outside the back office*. A server behind on types records nothing, nor does one with `CROMBOLO_SYNC_SCHEMA_AT_BOOT=false`. One with the same types that lacks a template published since would record it as deleted.

It can’t happen on one server that keeps its disk. It is for a second server, a container started again from its image, or an image rolled back.

## Plan

1. A test that starts a server on the folder as it was before a component was added and a template changed.
2. What it shows goes to the maintainer before anything is mended: today a deploy takes a template away by leaving it out of the folder, and somebody may rely on that.

## Acceptance criteria

- [ ] A test shows what such a start records, for a second server and for the same one started again, on SQLite and Postgres.
- [ ] What is to happen is decided, and written here.
