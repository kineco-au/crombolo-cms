# 888 — A language a workspace removes is gone once it is published

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.116.0
**Depends on:** —

## Story

As an administrator, I want publishing a workspace that removes a language to do what I was told it would, so that I know what the site has afterwards.

## Context

Found while building `861`, 2026-12-26, and shown by a test. Someone who publishes a workspace that removes a language is told *Its values go with it*, and has to accept that. The
language leaves `schema/languages.ts`, but the site still has it, with its pages' values: applying the files only adds and updates languages. Nothing is
lost. What they were told is wrong. In Main, `839` deletes the language and all that is in it.

Reported as well by people who host Crombolo, on 0.115.0: with no value in the language nothing is asked, the publish says it worked, and Main still lists the
language while `schema/languages.ts` and every new workspace do not. A page can then be given it in Main and in no workspace.

**For 0.116.0:** the maintainer asked for every bug found to be fixed in it (2026-12-26). Publishing deletes the language, as the person is told and has to
accept, and as `839` does in Main. That choice was made while building, not by the maintainer: it is to be named when the release is reported.

## Acceptance criteria

- [x] A test shows it first, with a languages file in Main and without.
- [x] After the publish, the site has what the person was told, by hand, on approval, at a scheduled time and in a release.
- [x] What `839` refuses is refused here, only someone who may do it in Main can publish it, what goes is listed with its counts, and all of it is
      in the publish's transaction.
- [x] A language with no values in it goes too, though nothing is asked; one that Main has put to use since is refused, saying so.
- [x] A site left with a language its file no longer has, by an earlier release, is told how to put it right in the release notes.
- [x] What undoing the publish brings back is said.
- [x] A languages file changed any other way, by an import or by hand, removes no language by itself, as now.
- [x] No new command. The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- `workspace-language-removal.ts` works out, as the publish plans its files, which languages the workspace took out: in what it
  began from or was last updated from, not in its own copy, still in Main's. `LanguageRepository.drop` deletes them last in the
  publish's transaction (`atEnd` in `workspace-merge-run.ts`), under its locks, after the pages, schedules and change are written.
- Where Main has no `schema/languages.ts`, a workspace's first change to its languages keeps Main's as what it began from. A copy
  made before this release has nothing kept, so the languages it lacks stay in Main and are written into the file.
- Any other language the published file would lack is kept in it. One an import into the workspace did not bring stays in Main, is
  left out of the file as before, and is no longer listed as removed.
- What goes is counted by `languageHoldings`, as `839` counts it, so words, hostnames, schedules, groups and earlier versions ask
  too. An acceptance kept with an approval or a time carries a mark of all that is in the language, and holds only while that is
  the same.
- Refused as in `839`; the workspace itself does not count among those waiting that hold the language. Permission: an
  administrator where it holds anything; otherwise whoever may change languages, and not someone limited to others.
- User groups' files are written without it as part of the change. `domains.ts` is written beside it and is not in the change,
  which another site could not take.
- Undoing brings the language back empty, without its hostnames, and says so first: *Not put back: Danish, What was in it*.
- **Not changed:** undoing at once a publish that *added* a language takes it out of the file and leaves it in Main.
- **Not run:** browser tests.
