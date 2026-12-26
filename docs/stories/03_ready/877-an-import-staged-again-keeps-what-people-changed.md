# 877 — An import staged again keeps what people changed

**Epic:** O — Building a site · **Priority:** should · **Size:** M · **Release:** 0.116.0
**Depends on:** —

## Story

As a developer whose pipeline imports a site's files into a workspace on each run, I want the next import to update that workspace and
keep what people changed in it, so that someone reviewing it can correct a page without the next run being turned away.

## Context

Asked for by people who host Crombolo, 2026-12-26, and put in 0.116.0 by the maintainer the same day. Checked in the code at 0.115.0:

- **`834` and `843` gave this to a change staged again** (`changes stage --keep-edits`). An import has no such option: once somebody
  opens its workspace, `import-staging.ts` refuses it, "is not a staged workspace of yours".
- **Both go through `stageSite`** (`change-transfer.ts`), which already takes `keepEdits`. An import passes `asImport`, and what it
  staged is then remembered as `{}`: there is nothing to compare the next one with.
- **A workspace nobody has opened** takes a second import today, added to what the first left there.

## Settled

As `834`, `843` and `837` do it:

- **Only when asked:** `--keep-edits`, with `--workspace`. Without it an import does as it does today.
- **What people changed there is kept,** where the import didn't change the same thing.
- **Where both changed the same thing,** the whole import is refused, with each conflict listed. Nothing in the workspace changes.
- **One waiting for approval, approved or scheduled** is refused, saying which.
- **Who may:** whoever may work in that workspace. Only its owner or an administrator replaces one.
- **`--delete-file`:** a file changed in the workspace is kept and listed.
- **What the last import brought and this one doesn't goes back to Main's,** unless someone edited it: a page it added goes, a page it
  changed is as Main has it (maintainer, 2026-12-26). So each import has to be whole, and the option's help says so.
- **Updating a workspace someone has opened doesn't send it for approval:** they send it when they have finished, and the answer says it
  was updated and not sent. A new one, or one nobody has opened, is sent as today (maintainer, 2026-12-26).
- **The back office** has no part in it: an import there always opens a workspace of its own.

## Plan

1. **What each import staged** is remembered with its workspace, as a change's is, whichever file it came from: a pipeline may give each
   run's file an id of its own, so it is found by the workspace. No migration is expected.
2. **`import-staging.ts`** passes `keepEdits`, and takes a workspace opened to work in.
3. **The option** on `crombolo site import` and `site apply`, on the remote with a capability of its own, and on the import operation
   `@crombolo/crombolo/host` gives (`contentImport` with `importStager`).
4. **One staged before 0.116.0** remembers nothing: it is updated only while nobody has opened it, and otherwise refused, saying why.
5. **Docs and release notes.**

## Acceptance criteria

- [ ] An import into a workspace someone has opened updates it when asked to keep edits, and what they changed there is kept.
- [ ] Unasked, an import does what it does today.
- [ ] What the last import brought and this one doesn't goes back to Main's, unless someone edited it, and the answer lists it.
- [ ] Updating a workspace someone has opened leaves it unsent, and the answer says so. A new or replaced one is sent as today.
- [ ] A conflict refuses it whole, listing each, and the workspace is as it was.
- [ ] One waiting for approval, approved, scheduled or somebody else's is refused, saying which.
- [ ] The answer says whether it updated, replaced or opened a workspace, and what was kept, in words and with `-o json`.
- [ ] `--dry-run` says the same and writes nothing.
- [ ] With `--delete-file`, a file changed in the workspace is kept and listed.
- [ ] `crombolo site import` and `site apply` have it, here and with `--profile`, and so does the operation; each run by a test.
- [ ] A site too old for it is told so before anything is sent.
- [ ] `docs/content-transfer.md` and `docs/remote-protocol.md` say so, with tests on SQLite and Postgres and release notes.
