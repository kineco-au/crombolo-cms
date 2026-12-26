# 837 — An import into a workspace deletes the files it names

**Epic:** K — Moving content · **Priority:** should · **Size:** M · **Release:** to be decided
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

- [ ] An import into a workspace takes a list of files to delete, each with the text or hash the caller last sent, if it
      has it. Without the list it deletes nothing, as now.
- [ ] Only files under `components/` that an import may write. A page, a type or a data type named is refused.
- [ ] Each is a deletion in the workspace like any other: in its diff, checked for what it would break, asked about as
      `file-removed` or `route-removed`, and put back by an undo.
- [ ] One changed on the site since is kept and listed. One already gone is passed over.
- [ ] A template whose type has pages is kept and listed, with how many pages.
- [ ] A file that another imports is refused, naming the other.
- [ ] Publishing any workspace that deletes a template says how many pages use it and how many are live, on the publish
      screen, in `crombolo workspace status` and in `workspace publish --dry-run`.
- [ ] `crombolo site import` and `crombolo import` take `--delete-file` with a workspace, with `--profile` and `-o json`,
      and so does the import an AI agent asks for; each run by a test, refusals and exit codes included.
- [ ] A site too old for it refuses before anything is sent.
- [ ] `docs/content-transfer.md` says so, with tests on SQLite and Postgres and release notes.
