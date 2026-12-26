# 837 — An import into a workspace deletes the files it names

**Epic:** K — Moving content · **Priority:** should · **Size:** M · **Release:** 0.114.0
**Depends on:** —

## Story

As a developer deploying a site from its repository, I want a file I deleted there to go from the site with the
deployment, so that a route I took out stops answering.

## Context

Asked for by people who host Crombolo, 2026-12-25. An import staged into a workspace deletes nothing or, as a replace,
everything its file lacks, pages included. `crombolo changes stage --prune` deletes files, and is not part of an import.

They found a second gap: publishing a workspace that deletes a page type's template asks for the removed file to be
accepted, and doesn't say that pages use it. Those pages would have nothing to draw them.

**Decided** (2026-12-26): the import is given a list. Crombolo does not work it out from the import before, since a
partial import could then delete files by mistake.

## Acceptance criteria

- [x] An import into a workspace takes a list of files to delete, each with the text or hash the caller last sent, if it
      has it. Without the list it deletes nothing, as now.
- [x] Only files under `components/` that an import may write. A page, a type or a data type named is refused.
- [x] Each is a deletion in the workspace like any other: in its diff, checked for what it would break, asked about as
      `file-removed` or `route-removed`, and put back by an undo.
- [x] One changed on the site since is kept and listed. One already gone is passed over.
- [x] A template whose type has pages is kept and listed, with how many pages.
- [x] A file that another imports is refused, naming the other.
- [x] Publishing any workspace that deletes a template says how many pages use it and how many are live, on the publish
      screen, in `crombolo workspace status` and in `workspace publish --dry-run`.
- [x] `crombolo site import` and `crombolo import` take `--delete-file` with a workspace, with `--profile` and `-o json`,
      and so does the import an AI agent asks for; each run by a test, refusals and exit codes included.
- [x] A site too old for it refuses before anything is sent.
- [ ] `docs/content-transfer.md` says so, with tests on SQLite and Postgres and release notes.

## Implementation

- `packages/server/src/import-deletes.ts` weighs the files named (`weighDeletes`): deleted, kept, gone, or refused, in which
  case nothing is staged. `change-transfer.ts` (`stageSite`, `asImport.deleteFiles`) adds the deletions to what the import
  changes.
- **Neither text nor hash given:** the file is deleted only where its last recorded change here was an import's own (written
  to Main by one, or published from an import's workspace nobody opened) and its text is still that. Otherwise it is kept and
  listed as `unknown`. A file kept by mistake is deleted next time, by naming its hash; someone's work deleted is lost.
- **One wrong name refuses the whole import,** so a mistake in the list is seen rather than half done. A file kept or gone
  does not.
- **A list always goes into a workspace,** whether or not a workflow covers what is brought, and cannot be used with a
  replace or *Skip the workflows*. The loss is not accepted for the person importing: `--to-main` leaves the workspace
  waiting for it.
- **A template** counts as deleted only where nothing draws its type afterwards. Library items keep it as pages do.
- **The count** builds on story 842: `TakenAway` has `template`, so the publish screen, an approver's request, `workspace
  status`, `publish --dry-run` and the list of the pages show it with no new screen. Unlike a property's, it counts the pages
  the workspace itself makes, and says how many are live.
- **`crombolo site import --workspace … --delete-file …`** stages and replaces nothing. It had no `--profile` before; without
  a list it still imports only here, and says to use `site apply --profile`. `crombolo import` is an old name that only says
  where the command is now, so it takes no flag.
- **Over HTTP** the list travels in the `Crombolo-Options` header, so the command refuses more than about 12,000 characters
  of it before sending. The capability is `import-deletes-files`.
- **Not seen:** a file named only in a string, such as an island by its name, is no import.
- Tests: `tests/import-deletes.test.ts`, `tests/import-deletes-cli.test.ts`, and one in `tests/workspace-accepting.test.ts`.
  Postgres is CI's.
