# 889 — A block is changed and published to Main in one command

**Epic:** P — The command line · **Priority:** could · **Size:** M · **Release:** 0.118.0
**Depends on:** 862

## Story

As someone who scripts a site where Main takes changes only from a workspace, I want to change one block and publish it in one command, so that I needn't make a workspace and publish it myself.

## Context

`content update`, `publish` and `unpublish` take `--to-main`: the change is made in a workspace named after the page, which is published at once. The commands that change a
block, `content block add`, `move`, `remove` and `update`, never had it. `862` asked for it by mistake, and the maintainer put it in a story of its own, 2026-12-26.

Until then: the block is changed with `--workspace`, and the workspace published.

## Acceptance criteria

- [ ] The four block commands take `--to-main`, with what `content update --to-main` does and refuses: a workflow that covers the page, a draft in Main not published, and
      a person who may not publish it.
- [ ] With `--culture`, that language alone is published (`862`).
- [ ] Refused, nothing is left behind: no workspace, and no change to the page.
- [ ] `--dry-run` says what it would do, and `-o json` what was published.
- [ ] Here and with `--profile`, each run by a test. A site too old for it is told so before anything is sent.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
