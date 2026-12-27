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

- [x] Tests show it first, for a page and a Library item: each version answers with the names it had, in each language, in Main and in a workspace.
- [x] A language added since isn't named in a version from before it, and one the version had no name in isn't given today's. A version kept without names, if any is, still reads.
- [x] Every other reader of an earlier version is looked at, and says a rename in one language where it says one without languages: comparing versions,
      *Changes* and its detail, undoing, a change sent to another site, notifications. The story lists each and what it did.
- [x] Rolling back restores what it did before, one language alone too.
- [x] `crombolo content history` and `diff` say the same. No new command. Tests on SQLite and Postgres, and release notes.

## Implementation

- `atVersion` (`packages/data/src/repositories/documents.ts`) answers with the version's own names, read several versions at once where its
  caller reads so. A language it does not name has the newest name from before it: in Main, or for a workspace's own version in the workspace
  and in Main as it began. A workspace's save in one language, and a release before 0.116's in Main, kept that one's name alone. With no
  earlier name the language is left out. A version naming none says its one name in the default language. `docs/data-model.md`, "A version's names".
- **Each reader, and what it did:**
  - `GET /document-version/{id}` and `/element-version/{id}`: today's names; now the version's.
  - *Compare versions* and *Changes'* detail (`compareVersions`): said a rename in one language already, from the names the version kept. One
    that kept none was given today's, and one that kept some left the others blank; both now read as above.
  - *What rolls back*, in a workspace (`rollsBack`): the same reading. It listed names a rollback leaves as they are; now it lists only those it changes.
  - *Changes'* list and `content history` (`history`): said a rename by language already. Not changed.
  - Undoing: puts pages back by rolling back, which was right, and makes one deleted for good again from what its change kept. Reopening a change's
    work as a workspace gave it the names from after the undo; now the change's own.
  - A change sent to another site (`stateAt`): both sides of a page said today's names, so a rename in one language was not sent as one. Now each says its own.
  - Notifications (`factsFor`): read only which page a version is of, and name it as it is now. They say no rename, with languages or without. Not changed.
  - The checks before a rollback, of pages and media: ask only whether there are languages. Not changed. Media reads as `581` left it.
  - `content history show`, `--diff` too: one name, today's; now the version's name in each language, and `names` in its JSON and over the remote.
- Rolling back is not changed. A version from before the type varied still leaves each language's name as it is, and *What rolls back* says so.
- No migration, no new command. `tests/version-names.test.ts` on SQLite and Postgres, and `tests/history-cli.test.ts`.
