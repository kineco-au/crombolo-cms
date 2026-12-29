# 1074 — An import of media goes on though a type is saved beside it

**Epic:** D — Members and identity · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1069

## Story

As an editor, I want a large import of pictures to finish though a colleague saves a type meanwhile, so that I don't have half of them and an error about an upgrade.

## Context

Read in the code while `1069` was built, 2026-12-30. Not tried.

An import of media files makes a change for each file. It copies the version of the site's types once for all of them (`createMediaImport` in `packages/server/src/media-transfer.ts`). A type saved midway raises the version, and each file after it would be refused with words about an upgrade. It can't hold the types for as long as an import may take, so it has to read the version again for each file.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Tried first, on SQLite and Postgres, here and with `--profile`.
- [ ] Every file goes in, and a file whose media type was changed or removed meanwhile is refused by name, with why.
- [ ] Every other long piece of work that writes in several transactions with one copy of the version was looked at: background jobs, an extension's or a site's own script, a sync of a feed. Each is mended or said here to need nothing.
- [ ] No operation is added, so nothing joins the pairs and sequences of 938.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
