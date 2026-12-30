# 862 — A page is updated and published in one language alone

**Epic:** P — The command line · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** —

## Story

As someone who looks after one language, I want `content update` to save and publish that language alone, so that I can do my
work and nobody else's draft goes live with it.

## Context

Found while building `831`, read in the code 2026-12-26. `content update --culture de-DE --set …` changes the German values only,
but two things reach further:

- **The save sends the whole page,** every language with its values as they were (`plannedIn` and `savePage`,
  `packages/server/src/content-commands`). Nothing in the others changes, but someone whose groups allow only some languages is
  refused, *You may not do that to this page*, as every language sent is checked.
- **`--publish` publishes every language the page has,** not the one named: `savePage` passes no language to `saveAndPublish`. A
  colleague's unfinished draft in another language goes live. `content publish --culture` publishes only those it names.

The block commands take `--culture` and `--publish` and save through the same function.

**Decided** (2026-12-26): `--publish` with no `--culture` publishes every language, as now, and says which. A value that all languages
share is seen in all of them, and scripts rely on it.

## Acceptance criteria

- [x] A test shows both first.
- [x] Someone limited to some languages can update a page that has others, in a language of theirs.
- [x] They are still refused another language, and a value that all languages share where the back office refuses it.
- [x] `--culture` with `--publish` publishes that language alone. The others stay as they were, drafts and live alike.
- [x] `--publish` without `--culture` publishes every language, as before.
- [x] What was published is said by language, and in `-o json`.
- [x] `content update`, `content block add`, `move`, `remove` and `update` do the same, here, with `--profile` and with `--workspace`, and `content
      update` with `--to-main`, each run by a test. No new command. (The block commands never had `--to-main`, and `1120` takes it out.)
- [x] The release notes say under *Upgrading* that a script using `--culture` with `--publish` to publish
      every language should leave `--culture` out of a publish of its own.
- [x] The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- **The save:** the whole page is still sent. `inTheirLanguages` (`packages/content/src/operations.ts`) drops what it says of a
  language the person may not edit where nothing there changed, checks the rest, and keeps those languages as stored. It is what
  media does (`withoutUntouched`, now in `policy.ts` for both). A language left out of such a save used to be cleared.
- **The publish:** `savePage` publishes the language `--culture` names, or all for none. All is refused to someone who may not edit
  every language of the page.
- **Shared blocks:** `deniedBlockLanguage` refuses a change to another language's words in a block all languages share, or to
  whether it shows there. Removing the whole block is a change to the shared value, allowed as that is.
- **Said:** `published in de-DE`, and `cultures` in `-o json`. The block commands answer `published` too.
- **Hosted sites:** `content-one-language` says a site publishes the language named. Without it `--culture` with `--publish` is
  refused before anything is sent. `--to-main` sends `cultures`, which older sites know.
- **Also:** a Library element does the same; `--culture de-de` is `de-DE`; a block command keeps a value set for one environment.
- **Gaps:** the block commands have no `--to-main`, so that criterion is met but for them. The back office still refuses someone
  limited to some languages a page holding blocks in another.
- **Tests:** `tests/content-one-language.test.ts`, `tests/content-one-language-cli.test.ts`.
