# 1052 — An import that changes nothing doesn’t say that it is done

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1015, 1039

## Story

As an editor, I want an import that can’t put something where I asked to say so, so that I don’t go looking for it.

## Context

Found 2026-12-29 by the sequences of `938` on the branch of `1015`: seeds 329493147 (pages) and 329494157 (media).

An import under something that only another workspace has answers that it is done, and nothing changes.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] It is refused before anything is written, and says that what it was to go under isn’t there, for pages, media and Library items, from the back office, the command line and the Management API.
- [x] It doesn’t say that another workspace has it, nor name it.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed** (`tests/import-under-what-isnt-here.test.ts`: all 5 failed; `tests/import-under-what-isnt-here-cli.test.ts`: both). The import answered that it was done and brought nothing. Its check also named the other workspace and the item in it.

- **Refused where every staged import begins:** `stage` in `packages/server/src/import-staging.ts` answers 409, *What it is imported into isn’t here. Choose another place.*, before a workspace is opened. Something the import's own workspace has can still be imported into.
- **The check says the same** as a blocking finding, `place-not-here`, and leaves out the findings that would name the item or its workspace.
- **An import straight to Main** is still refused naming the workspace, as `1016` decided: it was refused before, and says that publishing it first would do.

**Operations** (`938`): none is added. The sequence is kept as *imported into what another workspace made*, for pages, media and the Library.
