# 927 — A publish goes by Main's version, never the workspace's (0.116.0)

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** —

## Story

As a developer pushing my checkout to a workspace, I want it published whatever version its `schema.ts` says, so that somebody else's publish doesn't stop mine.

## Context

Reported on 0.115.0 by people who host Crombolo, and confirmed by reading, 2026-12-27.

`mergedDefinitions` (`packages/server/src/workspace-schema.ts`) raises the version it reads from Main's files with the workspace's laid over them. A checkout whose
`schema/schema.ts` says 1.0.0, pushed while Main is at 1.2.0, is staged and lists `schema.ts` as changed. Its publish is then refused, 409: "files are at 1.1.0+0, database at 1.2.0+0;
running in compatibility mode". Every publish of definitions raises Main's version, so any checkout falls behind as soon as somebody else publishes.

An upload in Settings and `schema-edit` (`packages/server/src/schema-transfer.ts`) already take a `schema.ts`'s URLs and never its version, as does a type saved in Main (`adapters/schema-files.ts`).

## Acceptance criteria

- [ ] Tests show it first: a checkout behind Main, and one ahead; a workspace open while another is published; several published together in a release; an approved one and a scheduled one;
      `crombolo workspace push` between linked copies; undoing a publish that raised it; Update from Main.
- [ ] The version is always Main's, as it is in the publish's own transaction, raised as the change needs.
- [ ] A `schema.ts` that differs in its version alone is no change: not listed, no conflict, nothing for a workflow to cover, nothing kept as an edit. Its URLs and environments still merge, and a
      version that differs beside them is neither a change nor a conflict.
- [ ] A version set on purpose in a workspace's `schema.ts` is ignored, and that is said where it is saved. A site's own deploy, where files win, is as it was.
- [ ] One way of doing it, for a workspace, an upload and a direct save.
- [ ] Nobody is told of versions in words like those above. A refusal of that kind that can still happen in a publish says what to do.
- [ ] No new command, no migration. Tests on SQLite and Postgres, docs, release notes.
