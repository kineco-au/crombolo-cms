# 897 — What is written in a language the site lacks is refused, and never dropped

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** 862

## Story

As someone writing a page in a new language, I want to be told when it can't be kept yet, so that I don't lose what I typed.

## Context

Reported by people who host Crombolo, 2026-12-26, on 0.115.0. In a workspace that adds French, a page saved there with a French version answers 200, and the French name is
gone: it isn't in the workspace, nor in Main after the publish, and nothing said so. Media refuses the same with *The site has no language "fr"*. A page's values are kept
against a language of Main's, and one a workspace adds is only in its file until the publish.

The maintainer asked for every bug found to be fixed in 0.116.0. Chosen while building, to be named when the release is reported: this story stops the loss
by refusing, on every kind of item. Writing in the language before it is published is `898`.

## Acceptance criteria

- [x] A test shows each first: a page made and a page saved, a Library item, a blueprint, in a workspace and in Main, with a language that the workspace alone has and with one nobody has.
- [x] Each is refused, naming the language, with nothing saved. For one the workspace has added, it says that it can be written in once the workspace is published.
- [x] The same through the command line, here and with `--profile`, imports, translation, a site's own code and MCP.
- [x] In a workspace, the back office doesn't offer a language there to write in that would be refused.
- [x] A client that sends an empty version in a language the site lacks, as some do, is not refused for it.
- [x] No new command. The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- `DocumentRepository.#inLanguagesHere` is the one check, at the start of every create and update, inside the transaction. It throws
  `UnknownLanguageError` for a name or a value in a language that Main lacks, and leaves out empty versions. A field all languages
  share is kept whichever language it is sent in.
- The refusal says a language is only in the workspace where the workspace's `schema/languages.ts` has it.
- Media asks the same check before its own plan (`planMediaSave`), which leaves out empty versions too.
- Imports, translation and the dictionary's commands compared with Main's languages already, and refuse as they did.
- `app-languages.js` replaces the back office's list of languages with those Main has, for the picker and the editors. It is read again
  when the person switches workspace.
- A publish, unpublish, schedule or bring-back naming such a language is refused before anything is written, by the operations of pages and
  Library items. Answered as done until now: a schedule to publish, an unpublish, a branch published, and `content publish --at`,
  `unpublish`, `unschedule` and `bring-back`. Publishing a page alone was refused already, in other words. A workspace still answers that
  it publishes and schedules nothing on its own. Media has none of these.
- Tests: `language-not-here`, `language-not-here-cli` (this folder, `--profile`, an agent), `site-content`,
  `media-language-names`, `media-language-backoffice`.
- Not covered: words in a language the site lacks inside a block's own value are stored as sent, and not dropped.
