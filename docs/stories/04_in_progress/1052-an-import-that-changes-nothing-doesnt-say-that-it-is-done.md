# 1052 — An import that changes nothing doesn’t say that it is done

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1015, 1039

## Story

As an editor, I want an import that can’t put something where I asked to say so, so that I don’t go looking for it.

## Context

Found 2026-12-29 by the sequences of `938` on the branch of `1015`: seeds 329493147 (pages) and 329494157 (media).

An import under something that only another workspace has answers that it is done, and nothing changes.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] It is refused before anything is written, and says that what it was to go under isn’t there, for pages, media and Library items, from the back office, the command line and the Management API.
- [ ] It doesn’t say that another workspace has it, nor name it.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
