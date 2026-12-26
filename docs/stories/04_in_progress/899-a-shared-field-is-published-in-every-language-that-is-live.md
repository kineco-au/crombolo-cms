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

5. Or C, opened after step 3, gives nl another name: its publish is refused as *its name in nl was changed in both the workspace and Main*, also with
   `publishes-shared-draft` accepted. Only C changed it. C opened before step 3 and edited after is refused too; C renaming before step 3 is published, and without E
   it works. They guess that step 3 leaves nl without the version that a workspace compares names with.

Which languages a publish makes live is settled by those the workspace knew of. What visitors see on nl's page after step 3 isn't known.

The maintainer asked for every bug found to be fixed in 0.116.0.

## Acceptance criteria

- [x] A test follows the steps, and shows first what nl's page gives a visitor after step 3.
- [x] A publish that changes a shared field leaves no language that is live in Main with an unpublished change, one added since the workspace opened among them, by hand, on
      approval, at a scheduled time and in a release.
- [x] A language with a real draft in Main, or taken down in Main, is asked about as now, and never published without a word.
- [x] The same for Library items, and for what else is shared: a page's template, its type's shared blocks and its place.
- [x] Undoing the publish puts each language back.
- [x] Someone who may not publish in every live language is told so, as `887` has it.
- [x] A name changed on one side alone is no conflict, whatever state the language is in, as in step 5.
- [x] A page left in this state by an earlier release can be published again from a workspace, renamed there or not, without the question and without a conflict nobody made. A test
      puts a page in that state as 0.115.0 leaves it.
- [x] No new command. The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- **What visitors saw after step 3:** the new value on nl's page as well. A shared value is served as of the page's latest publish,
  in whichever language that was, so nl was only marked as changed.
- **The publish** (`liveness`, `workspace-merge.ts`): a shared change publishes the languages the workspace has, as before, and those
  live in Main that it has not got (`WorkspacePageMerge.liveElsewhere`). Every way of publishing goes through it, and `mergeRefusals`
  reads the same plan, so someone limited to other languages is refused.
- **Behind, or a draft** (`#pendingIn`, `documents.ts`): a live language whose only newer values are shared ones already published in
  another is *behind*, which is not asked about. A name, a value of its own or a shared value published nowhere still is.
- **The false conflict:** a save that named some languages wrote a version naming those alone, so a workspace begun on it had no
  name to compare with. A version now names every language the page has. For one from an earlier release, the name is read from the
  latest version before it that has it, in a publish and in an undo or a rollback, which left such a name as it was.
- **What is shared:** every shared field, a shared block list among them, and a Library item's. A page keeps no template of its own
  in its versions, and a move or a new order makes no draft in any language: a test holds the order.
- **Choices.** A page somebody published by hand in Main in one language, after changing a shared field, looks the same as one left by an
  earlier release, and is not asked about either: visitors see that value already. Publishing one page to Main at once, naming a
  language, publishes that language alone.
- **Not changed:** publishing one language in Main by hand still marks the others as having an unpublished change.
- Tests: `tests/workspace-shared-every-language.test.ts`.
