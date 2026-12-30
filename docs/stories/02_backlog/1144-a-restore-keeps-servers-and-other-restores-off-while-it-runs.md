# 1144 — A restore keeps servers and other restores off for all of the time it runs

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1136

## Story

As someone who runs a site, I want nothing to start on it or restore over it while a restore runs, so that it never ends part one site and part another.

## Context

Seen while `1136` was built, 2026-12-30, and read from the code: none was tried. 0.117.0 refuses to start a server while a restore's note is there. What is left:

1. The note is written after the restore has taken its backup of the site as it is, so a server that starts during that backup isn't refused.
2. A server whose `backups/` is a folder of its own, as on another machine with one Postgres between them, never sees the note.
3. Two restores started together aren't refused, and each writes over the other's note.

Beside it, in the publishing request (`1135`): a dry run doesn't say that the blueprint a page is started from has been deleted, though the save refuses it; and a blueprint's id that isn't a UUID may be answered on Postgres with a server error, there and in the `Crombolo-Blueprint` header (`1010`).

## Acceptance criteria

- [ ] A test shows each first, or shows that it can't happen, on the database it is about.
- [ ] A server is refused from the moment a restore begins until it has ended, whichever folder its backups are in, with the words of `1136`.
- [ ] A second restore is refused while one runs, naming it and when it began.
- [ ] A restore that was stopped can still be run again, as in `952` and `1136`.
- [ ] A dry run of the publishing request refuses a deleted blueprint as the save does, and an id that isn't one is a 400.
- [ ] No new `crombolo` command: `restore`, `start` and `health` say it. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] `docs/operations.md`, and release notes.
