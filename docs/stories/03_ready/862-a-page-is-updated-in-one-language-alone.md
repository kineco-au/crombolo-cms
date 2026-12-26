# 862 — A page is updated and published in one language alone

**Epic:** P — The command line · **Priority:** must · **Size:** M · **Release:** to be decided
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

## To decide when planned

- **`--publish` with no `--culture`:** every language, as now, or only those the change touched. A value that every language
  shares is seen in all of them. Recommended: every language, as now, and say which were published.

## Acceptance criteria

- [ ] A test shows both first.
- [ ] Someone limited to some languages can update a page that has others, in a language of theirs.
- [ ] They are still refused another language, and a value that all languages share where the back office refuses it.
- [ ] `--culture` with `--publish` publishes that language alone. The others stay as they were, drafts and live alike.
- [ ] What was published is said by language, and in `-o json`.
- [ ] `content update`, `content block add`, `move`, `remove` and `update` do the same, here, with `--profile`, with `--workspace` and
      with `--to-main`, each run by a test. No new command.
- [ ] The release notes say under *Upgrading* what a script that relied on every language being published should do.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
