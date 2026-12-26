# 917 — An earlier version says the names it had (0.116.0)

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** —

## Story

As an editor choosing an earlier version of a page in several languages, I want each version to say the name it had, so that I can tell them apart and see a rename.

## Context

Reported on 0.115.0 by people who host Crombolo, and confirmed in the code, 2026-12-27.

A page of a type that varies by language, published three times under three names, answers every version with today's name
(`GET /document-version/{id}`). The values are right, and rolling back restores the old name, so each version keeps its own and only the reading is wrong:
`atVersion` (`packages/data/src/repositories/documents.ts`) takes a version's own name where the page has no language, and today's in every other
case. Media was put right by `581` (`#mediaNamesAt`). A Library item is read the same way as a page.

The same reading gives *Compare versions*, *Changes*, undoing, what a change sends to another site, and what a notification says changed.

## Acceptance criteria

- [ ] Tests show it first, for a page and a Library item: each version answers with the names it had, in each language, in Main and in a workspace.
- [ ] A language added since isn't named in a version from before it, and one the version had no name in isn't given today's. A version kept without names, if any is, still reads.
- [ ] Every other reader of an earlier version is looked at, and says a rename in one language where it says one without languages: comparing versions,
      *Changes* and its detail, undoing, a change sent to another site, notifications. The story lists each and what it did.
- [ ] Rolling back restores what it did before, one language alone too.
- [ ] `crombolo content history` and `diff` say the same. No new command. Tests on SQLite and Postgres, and release notes.
