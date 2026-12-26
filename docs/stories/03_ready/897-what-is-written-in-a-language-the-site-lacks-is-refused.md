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

- [ ] A test shows each first: a page made and a page saved, a Library item, a blueprint, in a workspace and in Main, with a language that the workspace alone has and with one nobody has.
- [ ] Each is refused, naming the language, with nothing saved. For one the workspace has added, it says that it can be written in once the workspace is published.
- [ ] The same through the command line, here and with `--profile`, imports, translation, a site's own code and MCP.
- [ ] In a workspace, the back office doesn't offer a language there to write in that would be refused.
- [ ] A client that sends an empty version in a language the site lacks, as some do, is not refused for it.
- [ ] No new command. The docs say so, with tests on SQLite and Postgres and release notes.
