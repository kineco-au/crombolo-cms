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

- [ ] A test holds a publish open at the moment that matters and shows it first, without waiting on a clock.
- [ ] The save is made, against Main as it is after the publish. Where it can't be, it is a 409 that says to try again, naming nothing of anyone else's.
- [ ] The same for every save that builds a workspace's definitions: page, element and media types, data types, templates, languages, and opening or updating a workspace.
- [ ] The same on several servers, on Postgres.
- [ ] A definition that really can't be used is still refused with its reason, as an answer and never an unhandled error.
- [ ] No new command. The docs say so, with tests on SQLite and Postgres and release notes.
