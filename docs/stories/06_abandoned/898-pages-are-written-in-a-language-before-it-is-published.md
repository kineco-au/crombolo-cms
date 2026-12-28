# 898 — Pages are written in a language before it is published

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** —
**Depends on:** 888, 896, 897

**Abandoned** 2026-12-28: superseded by `946`, which makes languages settings of the whole site, never changed in a workspace.

## Story

As someone adding a language to a site, I want to write its pages in the workspace that adds it, so that the language and its pages go live together.

## Context

Asked for by people who host Crombolo, 2026-12-26. A workspace holds a language it adds as a line in its copy of `schema/languages.ts`, with no row of its own. What is written in a
language is kept against its row, so nothing can be written in it until the workspace is published. `897` says so rather than lose it. Its site and its dictionary
use the language already.

## Acceptance criteria

- [ ] In the workspace that adds a language, its pages, Library items, blueprints and media are written, read, compared and shown on its site in it.
- [ ] Main, its visitors, its lists of languages and other workspaces have nothing of it before the publish.
- [ ] The publish brings the language in before what is written in it, in one transaction. A discarded workspace leaves nothing.
- [ ] Two workspaces that add the same language each keep what was written in it.
- [ ] The same from the command line with `--workspace`. No new command. The docs say so, with tests on SQLite and Postgres and release notes.
