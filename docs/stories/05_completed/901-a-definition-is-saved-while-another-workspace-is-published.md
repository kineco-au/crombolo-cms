# 901 — A definition is saved while another workspace is published

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 376

## Story

As someone changing a type or an editor in my workspace, I want it saved whatever anyone else is publishing, so that I am never told off for a type I never touched.

## Context

Reported by people who host Crombolo, 2026-12-26, on 0.115.0 with SQLite, with steps:

1. Workspace B is opened, and nothing changed in it. Workspace A makes a type, `t2`, and a page of it.
2. A's publish is started, and 15 to 65 ms later, while it runs, B saves a data type.
3. B's request ends in an error nobody handles: *The workspace's definitions cannot be used: content type "t2" was removed but 1 document(s) of it exist ("P2")…* A's publish works, and the same
   save just after it works. It failed in 17 of 26 tries, and in none after the publish.

They read it as B's copy of the definitions taken from before the publish and checked against pages from after it. The maintainer asked for every bug found to be fixed in 0.116.0.

## Acceptance criteria

- [x] A test holds a publish open at the moment that matters and shows it first, without waiting on a clock.
- [x] The save is made, against Main as it is after the publish. Where it can't be, it is a 409 that says to try again, naming nothing of anyone else's.
- [x] The same for every save that builds a workspace's definitions: page, element and media types, data types, templates, languages, and opening or updating a workspace.
- [x] The same on several servers, on Postgres.
- [x] A definition that really can't be used is still refused with its reason, as an answer and never an unhandled error.
- [x] No new command. The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- **Cause:** a request brings its workspace to Main's types as it starts, then waits for the schema lock the publish holds. Once it had the lock it built the workspace from the copy taken before the publish, and checked that against pages from after it.
- `rebuilt` in `packages/server/src/workspace-schema.ts` is now the one way a workspace's rows are built from its files: under the schema lock, in one transaction, following Main first. A staged change, on a transaction of its own, takes only the types Main made since.
- `ensureBuilt` follows Main again under the lock. Opening, updating from Main, settling a file, a move to a folder, an undo and a language's save take the lock too; some took none.
- Where Main's types don't build with the workspace's, it keeps its own as before. If Main's pages then use a type it has not got, that is `MainMovedOn`: a 409 naming nothing of anyone's.
- `packages/server/src/definitions-refused.ts` answers any refused definitions on every route, as a 409 with the reason. A type in use is named without its pages.
- A template's save builds no types, so it is not the fault described; it is tried beside the others.
- `tests/workspace-saved-while-publishing.test.ts` holds a publish once it has the lock, starts the save, and lets the publish go when the save asks for the lock. Before the fix the data, page, element and media type saves failed with the reported words. Languages, updating and opening did not fail; they are held to it now.
- On SQLite the lock is one process's, so a command run beside a server is not queued behind its publish, as before.
