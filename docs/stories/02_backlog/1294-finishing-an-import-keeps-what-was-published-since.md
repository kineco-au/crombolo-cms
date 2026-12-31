# 1294 — Finishing an import keeps what was published since

**Epic:** K — Moving content · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1290

## Story

As someone who hosts Crombolo, I want an import that was cut short to be finished without undoing what was published or saved since, so that nobody loses work to an import they thought was over.

## Context

An import commits its content first and puts its files in place after. Where its server stops between the two, or loses its lock there (1290), the import stays noted, and a server with its folder finishes it within a minute or when it next starts.

Finishing it moves whole folders: what the site has in `components/`, say, goes to the import's folder, and the import's own copy takes its place (`swapStaged`, `packages/server/src/bundle-sections.ts`). That copy was made as the import began. So a file saved or published between the import's commit and its finish is replaced by the older one. It is kept in the import's folder, and nobody is told. Nothing makes a publish or a save wait while an import is still to be finished.

This is from reading the code, and is to be shown by a test first. It is the same for a server killed at that point since 0.117.0 (952) at the latest.

## Plan

1. The import notes, in its plan, what each file it will change was when it made its copy.
2. Finishing it goes file by file. A file that is still as it was then takes the import's. One that has changed since stays, and so does one added since. One deleted since stays deleted.
3. What stayed is said: in the log, and on the import's change, as an undo says what it left.
4. An undo of an import finished late asks of those files as it does of any changed since the import.

The decision for each file is a function of the three texts (as it was, as it is, the import's), in a file of its own and tried with a table of cases.

**Beside 1284**, by its rule as told, its doc not read yet: 1284 keeps what is saved to a site's files while an import runs, and this keeps what is saved between its commit and its finish. Both swaps go through `swapStaged`, and both compare a file with what it was when the import made its copy. If 1284 makes that comparison there and keeps what it compares with in the import's folder, only the tests below and what is said are left for this story.

## Acceptance criteria

- [ ] An import stopped after its content committed, and a page type or a template saved or published before it is finished: the later one is there afterwards, in the files and in the database.
- [ ] The same where the import lost its lock and its server went on.
- [ ] A file added since stays, and one deleted since stays deleted.
- [ ] A file not changed since is the import's, for a merge and for a whole replace.
- [ ] What stayed is named in the log and on the import's change.
- [ ] Undoing the import afterwards leaves what was changed since, as it does today.
- [ ] An import noted by an earlier release, with nothing to compare with, is finished as that release would have.
- [ ] `crombolo changes show` names what stayed.
- [ ] `docs/content-transfer.md`, "Cut short", says what is kept.
