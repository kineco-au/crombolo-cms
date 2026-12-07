# 530 — Upgrade definitions on a copy leaves the database alone

**Epic:** U — The Components tab · **Priority:** should · **Size:** S
**Depends on:** 521, 529

## Story

As someone who converts a copy of a site's definitions to check or stage the upgrade before
applying it, I want to tell `crombolo upgrade definitions` which database, if any, it may
write, so that converting a copy never rewrites the workspaces of the site that copy came
from.

## Context

`crombolo upgrade definitions` reads its folders from the configuration
(`CROMBOLO_SCHEMA_DIR`, `CROMBOLO_COMPONENTS_DIR`) and, on the 0.93-layout path, opens the
configured database (`withLayoutDb`, `packages/cli/src/support/upgrade-layout.ts`) and
rewrites every open workspace's `workspace_file` rows.

That is right when the command runs on the site itself. It is wrong when it runs on a copy:
pointing the folders at a scratch copy while the database setting still names the real
site makes the command rewrite the real site's workspaces to match files that were only
moved in the copy. Nothing in the command's output says which database it wrote, and
`--dry-run` is the only guard.

A tool that stages an upgrade (convert a copy, check it, then write the result back) has to
remember to strip the database settings or always pass `--dry-run`, and get it right in
every place it runs the command.

## Checked against the code (2026-12-07)

- **The folders and the database are separate settings**, and the command has no notion
  of a site's "own" folders beyond what the configuration gives it. A copy of a site's
  files is the same files, so nothing the command can read tells a copy from the site.
  A refusal that guesses would be wrong either way; the criteria below name the
  database instead, before anything is written.
- **`--dry-run` already writes nothing:** `pagesOnTemplates` connects `readOnly`, and
  `moveLayout` returns before `withLayoutDb`. It also says nothing about workspaces.
- **Files converted without their workspaces need a second step.** Today nothing converts
  workspaces once the site's files are in the new layout (story 529, "A site already
  converted is never repaired"). `--no-workspaces` is only safe once 529's repair run
  exists, which is why this story follows it.

## Acceptance criteria

- [ ] `--no-workspaces` converts the files only and never opens the database. The output
      says the workspaces were left, and how many are open where that can be read.
- [ ] Without the flag, the output names the database whose workspaces it rewrote, and how
      many workspaces and files it changed.
- [ ] Before it writes, and under `--dry-run`, the command says which database it found:
      the SQLite file, or the Postgres host and database name, never a password, with how
      many workspaces are open in it. `-o json` carries the same.
- [ ] After `--no-workspaces`, the output says the workspaces still need converting and
      names the command that does it on the site itself (story 529's repair run).
- [ ] `--dry-run` never opens the database for writing, on either path, and a test holds
      it.
- [ ] `docs/schema-as-code.md`, "Converting a site", says how to convert a copy safely:
      `--no-workspaces` on the copy, then the command on the site once the files are
      written back.
- [ ] `docs/cli/commands.md` and `clispec.json` regenerated; tests on SQLite and Postgres.

## Decision (2026-12-07)

- **No guess: the command names the database.** It never tries to tell a copy from the
  site. Before writing, and under `--dry-run`, it names the database it found, through
  `describeDatabase` (`packages/server/src/config.ts`: the SQLite file, or the Postgres
  host and database, never a password), with how many workspaces are open in it; a tool
  staging an upgrade passes `--no-workspaces`. Rejected: refusing where the folders come
  from the environment or the SQLite file is outside the site, both ordinary on a host,
  so such hosts would always need an override; and asking before writing, which a tool
  without a terminal cannot answer, so it adds a prompt to the same flag.

## Plan

1. **The flag** (`upgrade/definitions.ts`): `--no-workspaces`, on both the TOML path
   (story 529) and the 0.93-layout path. With it, `withLayoutDb` is never called: the
   files are applied alone, and the output says the workspaces were left and names the
   command to run on the site itself (529's repair run).
2. **Counting what is open:** a read-only connection, as `pagesOnTemplates` already
   makes, counts the open workspaces. With `--no-workspaces` the count is said where it
   can be read and left out where it cannot; nothing is ever opened for writing.
3. **Naming the database:** before writing and under `--dry-run`, a line with
   `describeDatabase(config)` and the count; after writing, the workspaces and files
   rewritten. `-o json` gains `database` (the description), `workspacesOpen`, and
   `workspaces` (`{ left: boolean, changed: string[], files: number }`), declared in the
   command's `outputFields`.
4. **Tests**, on SQLite and Postgres: `--no-workspaces` leaves a workspace's rows as they
   were and never connects for writing; the output names the database without a password
   (a Postgres URL with one); `--dry-run` connects read-only on both paths; the JSON
   fields.
5. **Docs:** `docs/schema-as-code.md`, "Converting a site", on converting a copy
   (`--no-workspaces` on the copy, then the command on the site once the files are written
   back); `bun run cli:spec` for `docs/cli/commands.md` and `docs/cli/clispec.json`;
   a release-notes bullet.

## Notes

Found while staging a 0.92 → 0.94 upgrade by converting a copy of a site's definitions.
