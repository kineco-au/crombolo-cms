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

- [ ] A test shows it first, with a languages file in Main and without.
- [ ] After the publish, the site has what the person was told, by hand, on approval, at a scheduled time and in a release.
- [ ] What `839` refuses is refused here, only someone who may do it in Main can publish it, what goes is listed with its counts, and all of it is
      in the publish's transaction.
- [ ] A language with no values in it goes too, though nothing is asked; one that Main has put to use since is refused, saying so.
- [ ] A site left with a language its file no longer has, by an earlier release, is told how to put it right in the release notes.
- [ ] What undoing the publish brings back is said.
- [ ] A languages file changed any other way, by an import or by hand, removes no language by itself, as now.
- [ ] No new command. The docs say so, with tests on SQLite and Postgres and release notes.
