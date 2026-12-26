# 838 — A language in use is not deleted

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.113.1
**Depends on:** 581

## Story

As an administrator tidying a site's languages, I want one that is still used to be refused, saying by what, so that
nobody's translations or files go without my knowing.

## Context

Found 2026-12-26, after 0.113.0. The back office asked only its ordinary question before deleting a language, and:

- **used by media alone,** the language went, with the names, values and files of every item in it, unsaid and for good
  (story `581`);
- **used by a page or a user group,** it answered with a server error, as before 581. Dictionary words, a host name and a
  schedule did the same.

`crombolo languages remove` refused for pages and media, and failed for a user group once `schema/languages.ts` had
been written.

**Decided** (2026-12-26): refused everywhere in 0.113.1. Story `839` then lets an administrator see what goes and delete it.

A media type that no longer varies keeps its other languages for its return, and those are not counted, as the command
never counted them. Taking a language out in a workspace is as it was: publishing asks for the loss to be accepted.

## Acceptance criteria

- [x] A test shows the media's files going, first.
- [x] Deleting a language is refused with `409` while pages, Library items, media, dictionary words, host names,
      schedules or user groups use it, saying how many of each and naming the groups. Nothing is changed.
- [x] Earlier versions, the recycle bin and open workspaces count.
- [x] One that nothing uses is deleted, as before.
- [x] `crombolo languages remove` refuses in the same words, before the site's file is written, with `--dry-run` too. No
      new command: it is one that exists.
- [x] `docs/data-model.md` says so, with tests on SQLite and Postgres and release notes.

## Implementation

- **`packages/data/src/repositories/language-use.ts`** counts what uses a language and says it. `LanguageRepository.delete`
  asks it inside its own transaction, so nothing can start using the language in between, and `usedBy` answers the command
  line before it writes `schema/languages.ts`.
- **Empty dictionary translations** don't count, and go with the language.
- **What is counted** is any row that names the language, an earlier version's among them, so a language once used by a
  page stays until the page is deleted for good. Story `839` is the way through.
