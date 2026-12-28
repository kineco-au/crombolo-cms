# 978 — A staged import changes only what its file holds

**Epic:** K — Moving content · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who applies files to a site, I want what the files don’t mention to stay as it is, so that a deploy never opens a members-only page or empties a field.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

An import that goes into a workspace takes a missing access rule for *none* and missing times for *cleared*, and empties each value and language the file lacks (`difference` and `stagePage` in `packages/server/src/change-transfer.ts`). One written straight to Main leaves them (`packages/transfer/src/import.ts`). Content files never carry a rule or a
time, so on a site whose Main is changed only from a workspace, `crombolo site apply --to-main` makes a members-only page public with nobody asked. `asImported` puts right only what is live.

A replace differs too: straight to Main it leaves a rule the file lacks, unsaid, and staged it takes it off.

**Decided while writing this:** a replace leaves the rule either way and names it, as opening a page is the worse mistake.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] The same file leaves the same rules, times, values and languages staged and published as it does written straight to Main, for pages, media and Library items.
- [x] An access rule is taken off only by a file that says so. A replace names each page whose rule it leaves, in the check and the answer.
- [x] `changes stage`, which measures from what a source had before, still carries a removal.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**The faults, shown first** (`tests/import-leaves-the-rest.test.ts`, each case written straight to Main and staged with `--to-main`). Staged, a members-only page lost its rule; a field, a time and a
language the file lacks were emptied, for pages, media and Library items. Straight to Main those were right. Two more showed there: a replace left a rule and never said so, and a media item whose file
names only its creator lost its rule and its own settings.

- **The staging leaves out what the file doesn't mention** (`unsaidAsHere`, `packages/server/src/change-transfer.ts`), where the difference is made, so an import staged again (`877`) goes by it too.
  Fields, languages and times are filled in from Main, but for a replace. An access rule is left out of the change altogether, for a replace as well.
- **One place says whose rule is left** (`packages/transfer/src/rules-left.ts`): the check, both imports, `site import`, `pull`, and `push` through `push-check`. Media are named with pages.
- **What says that a rule is taken off** is a change: one sent between sites, or `changes stage`. That is as it was, held by "carries who may see a page and when it comes down, set and taken away" in `tests/site-staging.test.ts`.
  A site file has no way to say it, and none was added, as nothing would write it.
- **A staged import that changes nothing** now gives its notes too: they were dropped with the empty workspace.
- Who may see media is still left out of a staged import, and said (`604`).

No migration, no new command.
