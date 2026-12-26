# 899 — A shared field is published in every language that is live

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 817, 862

## Story

As someone publishing a workspace, I want a change to a field that every language shares to go live in each of them, so that nobody is asked later about a draft
that nobody made.

## Context

Reported by people who host Crombolo, 2026-12-26, on 0.115.0, with steps:

1. In Main, a page live in en-US, of a type that varies by language, with one field, `shared`, that doesn't.
2. Workspace E changes `shared` and is left open. Workspace N gives the page an nl version and is published: both languages are live.
3. E is published: Main has the new `shared`, en-US is *Published* and nl is left with an unpublished change.
4. Workspace C, opened now, changes `shared`: its publish is refused with `publishes-shared-draft`, which asks about a draft in Main that nobody made.

Which languages a publish makes live is settled by those the workspace knew of. What visitors see on nl's page after step 3 isn't known.

The maintainer asked for every bug found to be fixed in 0.116.0.

## Acceptance criteria

- [ ] A test follows the steps, and shows first what nl's page gives a visitor after step 3.
- [ ] A publish that changes a shared field leaves no language that is live in Main with an unpublished change, one added since the workspace opened among them, by hand, on
      approval, at a scheduled time and in a release.
- [ ] A language with a real draft in Main, or taken down in Main, is asked about as now, and never published without a word.
- [ ] The same for Library items, and for what else is shared: a page's template, its type's shared blocks and its place.
- [ ] Undoing the publish puts each language back.
- [ ] Someone who may not publish in every live language is told so, as `887` has it.
- [ ] A page left in this state by an earlier release is put right by its next publish without the question, or the release notes say what to do.
- [ ] No new command. The docs say so, with tests on SQLite and Postgres and release notes.
