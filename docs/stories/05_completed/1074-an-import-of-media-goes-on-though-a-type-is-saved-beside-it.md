# 1074 — An import of media goes on though a type is saved beside it

**Epic:** D — Members and identity · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1069

## Story

As an editor, I want a large import of pictures to finish though a colleague saves a type meanwhile, so that I don't have half of them and an error about an upgrade.

## Context

Read in the code while `1069` was built, 2026-12-30. Not tried.

An import of media files makes a change for each file. It copies the version of the site's types once for all of them (`createMediaImport` in `packages/server/src/media-transfer.ts`). A type saved midway raises the version, and each file after it would be refused with words about an upgrade. It can't hold the types for as long as an import may take, so it has to read the version again for each file.

## Acceptance criteria

- [x] A test shows each fault first, committed failing: `tests/media-import-types-saved.test.ts`.
- [x] Tried first, on SQLite and Postgres, here and with `--profile`. Below: with `--profile` no file was refused.
- [x] Every file goes in, and a file whose media type was changed or removed meanwhile is refused by name, with why.
- [x] Every other long piece of work that writes in several transactions with one copy of the version was looked at: background jobs, an extension's or a site's own script, a sync of a feed. Each is mended or said here to need nothing. Below.
- [x] No operation is added, so nothing joins the pairs and sequences of 938.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## What the failing tests showed

- **Here:** every file after the save was refused: *four.png was not imported. This server is at schema 1.0.0+0 but the database is at 2.0.0+0; writes are refused until it is upgraded.* The file being sent as the type was saved was refused too.
- **With `--profile`** every file went in: the site reads the version for each request. A type changed meanwhile was not noticed there either.
- **A type saved in the back office** on a site whose files can be written raises no version, so nothing was refused. A publish of a workspace with types, a deploy and a sync raise it.
- **A type changed so that it takes the files no more** went unnoticed: the import had read the types once, so the next file was made as a type that doesn’t take it.
- **A script** that wrote pages, then Library items, was refused in the same way.

## Implementation

- `followingState` (`packages/data/src/schema-state.ts`) is the state of what has no definitions of its own, such as a command. `assertNodeMayWrite` and `visibleStateIdFor` move it on to where the database is, inside the transaction that writes, so nothing can be saved in between. A server’s own state is where its files are, and still refuses.
- `createMediaImport` (`media-transfer.ts`) uses it, and reads the types again once the version or its hash has changed.
- `lastingMediaTypes` remembers which media type a file of each ending was made as in each folder. The next like it that would be made as another, or as none, is refused by name. For a hosted site the command remembers it, from `typeKey` in the answer, before the file is sent; a site of an earlier release doesn’t give it, and nothing is said.
- **It stops there,** as an import does at any file refused, and what went in stays. Going on with the other files would be another behaviour, and wasn’t asked for.

**The other places** that copy the version once and write many times:

| Place | |
| --- | --- |
| `siteDocumentOperations`, `siteElementOperations`, media in `content-operations.ts`: a site’s or an extension’s own script, and the commands | Mended |
| The import and match of products (`commerce/match.ts`), which writes through them | Mended with them |
| Blueprints (`content-commands/blueprints.ts`), linking members (`member-links.ts`), members’ own operations (`member-admin.ts`) | Mended. The last copied a running server’s state too, so it would have stayed behind a type saved later; it now shares it |
| Background jobs, scheduled times, the site’s and members’ content API | Nothing needed: they use the server’s own state, which moves on with it |
| A members or users file, an import, an undo, an extension’s root page | Nothing needed: they hold the types (`1046`, `1069`) |
| Publishing a workspace’s types (`workspace-schema.ts`) | Nothing needed: it holds the types, and its refusal is for a server that really is behind |
| History, previews, exports, checks, the lists of media | Nothing needed: they only read, or are one short step |
