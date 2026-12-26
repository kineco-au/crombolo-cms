# 907 — Answering one conflict settles no other

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 902

## Story

As someone settling what a workspace and Main both changed, I want each answer to settle only what I answered, so that nobody's change is lost without my being asked.

## Context

Found by reading while building `902`, 2026-12-26; not reproduced yet. Answering one field of a page settles its other conflicting fields as the workspace has them. The back office and
`crombolo workspace resolve` send one field at a time, so Main's value of the others is dropped at the publish and nobody was asked. The maintainer asked for every bug found to be fixed in 0.116.0.

## Acceptance criteria

- [ ] A test shows it first, over the API and from the command line: a page with two conflicting fields, one answered, or the story says why it isn't a fault.
- [ ] A field not answered is still a conflict: it is still shown, and still stops the publish.
- [ ] The same for a name, a place, access and a field in one language, for media, Library items and blueprints, and between two workspaces and with a copy on another site.
- [ ] Settling asks only for the right to change what is answered (`902`).
- [ ] An answer given before the upgrade stands for what it named.
- [ ] No new command. The docs say so, with tests on SQLite and Postgres and release notes.
