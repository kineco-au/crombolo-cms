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

- [ ] A test shows each fault first, committed failing.
- [ ] The same file leaves the same rules, times, values and languages staged and published as it does written straight to Main, for pages, media and Library items.
- [ ] An access rule is taken off only by a file that says so. A replace names each page whose rule it leaves, in the check and the answer.
- [ ] `changes stage`, which measures from what a source had before, still carries a removal.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
