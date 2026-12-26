# 900 — Undoing a publish that added a language takes it out again

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.116.0
**Depends on:** 888

## Story

As an administrator undoing a publish, I want a language it added to go again, so that Main and its files say the same.

## Context

Found while building `888`, 2026-12-26: undoing a publish that added a language takes it out of `schema/languages.ts` and leaves it in Main. A page can then be given it in Main and in no
workspace, as with the fault `888` put right. The maintainer asked for every bug found to be fixed in 0.116.0.

## Acceptance criteria

- [x] A test shows it first, with a languages file in Main and without, undone in Main and in a workspace.
- [x] The language is deleted from Main as `888` does it. Where something has been written in it since, the undo says what goes and it has to be accepted, or is refused as Main refuses it.
- [x] A language that was there before the publish is never taken by it.
- [x] The same for a dictionary, a user group or a hostname that names it.
- [x] An older `crombolo revert` against this release says something readable of a language that comes back empty (`888`), not *undefined*.
- [x] No new command. The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- A change keeps each language it added to Main as `languages-added/<code>` among its items, which no list of files shows and no
  other site is sent. A publish, a revert that brings one back and a save in Settings write it.
- `undone` (`workspace-schema.ts`) plans what an undo writes. It takes the languages the change added, with `888`'s own plan of what goes,
  what refuses it and which user groups and hostnames change, and keeps in the file any that was in Main before.
- In Main the undo deletes them last in its transaction, and the files left over after the commit. In a workspace the language is
  taken out of the workspace's file, and `888` asks as it is published.
- What goes is said in the preview (`goes`) and accepted in the `POST`. The back office accepts just what it showed, so
  more written since is asked again. `crombolo revert` has `--accept <item>`, as other commands do.
- A language that comes back empty is in `emptied`, and in `items` as `empty`, which an older command line prints as it is.
- A change made before 0.116.0 kept nothing of it, so its languages stay, in Main and in the file.
- **Not run:** browser tests.
