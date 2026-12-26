# 900 — Undoing a publish that added a language takes it out again

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.116.0
**Depends on:** 888

## Story

As an administrator undoing a publish, I want a language it added to go again, so that Main and its files say the same.

## Context

Found while building `888`, 2026-12-26: undoing a publish that added a language takes it out of `schema/languages.ts` and leaves it in Main. A page can then be given it in Main and in no
workspace, as with the fault `888` put right. The maintainer asked for every bug found to be fixed in 0.116.0.

## Acceptance criteria

- [ ] A test shows it first, with a languages file in Main and without, undone in Main and in a workspace.
- [ ] The language is deleted from Main as `888` does it. Where something has been written in it since, the undo says what goes and it has to be accepted, or is refused as Main refuses it.
- [ ] A language that was there before the publish is never taken by it.
- [ ] The same for a dictionary, a user group or a hostname that names it.
- [ ] An older `crombolo revert` against this release says something readable of a language that comes back empty (`888`), not *undefined*.
- [ ] No new command. The docs say so, with tests on SQLite and Postgres and release notes.
