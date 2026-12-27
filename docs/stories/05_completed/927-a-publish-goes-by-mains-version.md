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

- [x] Tests show it first: a checkout behind Main, and one ahead; a workspace open while another is published; several published together in a release; an approved one and a scheduled one;
      `crombolo workspace push` between linked copies; undoing a publish that raised it; Update from Main.
- [x] The version is always Main's, as it is in the publish's own transaction, raised as the change needs.
- [x] A `schema.ts` that differs in its version alone is no change: not listed, no conflict, nothing for a workflow to cover, nothing kept as an edit. Its URLs and environments still merge, and a
      version that differs beside them is neither a change nor a conflict.
- [x] A version set on purpose in a workspace's `schema.ts` is ignored, and that is said where it is saved. A site's own deploy, where files win, is as it was.
- [x] One way of doing it, for a workspace, an upload and a direct save.
- [x] Nobody is told of versions in words like those above. A refusal of that kind that can still happen in a publish says what to do.
- [x] No new command, no migration. Tests on SQLite and Postgres, docs, release notes.

## Implementation

The 11 tests first written in `tests/publish-by-mains-version.test.ts`, and one in `tests/linked-workspaces.test.ts`, failed before the change. The rest came with it.

- **The version.** `mergedDefinitions` raises the version in Main's `schema.ts`, read before the workspace's files are laid over Main's. `settingsAt` (`packages/server/src/mains-version.ts`) writes the raise for a publish, an upload and
  a type saved in Main.
- **No change.** `atVersionOf` (`packages/core/src/settings-version.ts`) puts one `schema.ts` at another's version, `upgradedFrom` with it, and leaves every other line. `WorkspaceFileRepository` keeps a workspace's at the version it began
  from, and reads one kept before 0.116.0 so. Merges compare the workspace's sides at Main's version. A checkout, a change and a linked copy are read at Main's as they come in.
- **History.** Each publish of a type left Main's raised version in the history as *Changed outside the back office*, which then stopped an earlier change to `schema.ts` from being undone. It isn't kept now, and what is there from before
  stops nothing.
- **Set on purpose.** The docs said nothing of it in a workspace, so it is ignored. A push whose version is later than Main's is told; one merely behind is told nothing.
- **A server older than the database** refuses in `860`'s words, a publish of pages alone among them, which failed with no answer. It looks at no scheduled workspace or release, so each waits for the newer server.
- An undo is published as a breaking change, as before, so it raises the first number.
- Docs: `docs/schema-as-code.md`, "The version is Main's". No migration, no new command.
