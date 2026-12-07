# 529 — A site converted from TOML takes its open workspaces with it

**Epic:** U — The Components tab · **Priority:** must · **Size:** M
**Depends on:** 521

## Story

As someone upgrading a site from before 0.93 that has work in progress in open workspaces,
I want `crombolo upgrade definitions` to convert each open workspace's copy along with the
site, as it does for a site already on the 0.93 layout, so that the work survives the
upgrade and merges afterwards with only its own changes.

## Context

Story 521 decided that the command "converts any older site, TOML or 0.93 layout, its open
workspaces with it", and ticked "a workspace open across the conversion merges afterwards
with only its own changes". In 0.94.0 that holds only for a site already on the 0.93
layout.

`packages/cli/src/commands/upgrade/definitions.ts` (v0.94.0) plans a TOML conversion first.
Only where that plan writes and removes nothing does it call `moveLayout`, which is the one
path that opens the database (`withLayoutDb`) and rewrites `workspace_file` rows
(`moveWorkspaceFiles`). A site that still has TOML takes the `applyConversion` branch and
returns without touching its workspaces.

A workspace opened before 0.93 holds copies of the shared `schema/` TOML files and of the
templates at `components/<alias>.tsx` (`sharedCopied` in `workspace-schema.ts`, v0.92.0).
`movedKey` maps only the 0.93 layout's folders, so even a second run of the command, which
would now take the `moveLayout` branch, would not move those copies. After the upgrade:

- each open workspace's schema copy holds `.toml` files, which 0.94 refuses to read;
- its templates sit at paths 0.94 no longer reads;
- merging it would write the old paths back into the shared tree.

The only safe course today is to merge or discard every open workspace before upgrading.
That is not what the release notes say, and it is a lot to ask of a site with many people
working.

## Checked against the code (2026-12-07)

- **The branch is as described.** `run()` returns `this.moveLayout(…)` only where
  `plan.writes.size === 0 && plan.removes.length === 0`; otherwise it calls
  `applyConversion` and never opens the database for writing.
- **A site already converted is never repaired.** `moveLayout` answers "Nothing to
  convert" and returns before `withLayoutDb` when `planLayout` finds no file to move. So a
  site converted by 0.94.0, or one whose converted files were written back from a copy
  (story 530), keeps its workspaces' old rows however often the command is run.
- **What a 0.92 workspace holds.** `snapshot` copies every shared file (`sharedCopied`):
  all of `schema/` and each copied area, with the text at open and the text now. The
  site as the workspace opened it and as the workspace has it can therefore both be
  rebuilt from its rows alone, which is what makes a repair after the fact possible.
- **The conversion is of a whole site, not of a file.** `planConversion` reads a
  directory: a type's TOML and its template become `components/content-types/…`, template
  lines move between files, and one file's output depends on others. A workspace's rows
  cannot be mapped one at a time, as `movedKey` maps the 0.93 layout's.
- **The server's guard is partial.** `changeFileProblem` (`workspace-schema.ts`) refuses
  a change read from outside that names an old folder. A row already in a workspace is
  held to `isPlainFilePath` alone, and a `.toml` under `schema/` is under no old folder,
  so nothing stops a workspace left behind being opened or merged.
- **There is no `docs/upgrading.md`.** The command is described in
  `docs/schema-as-code.md`, "Converting a site", and `docs/packaging-and-upgrades.md`.

## Decisions (2026-12-07)

- **A workspace's copy is converted as two rebuilt sites.** For each open workspace, two
  sites are rebuilt in temporary folders from its rows: the site as the workspace opened
  it (each row's text at open over the site's other files) and the site as the workspace
  has it (each row's text now). The same `planConversion` runs over each, and the
  workspace's rows are written from the two results: base from the first, current from
  the second. Rejected: converting only the files a workspace changed, which cannot be
  right where a change in one file alters another's output; and refusing to upgrade until
  every workspace is merged or discarded, which asks too much of a site with many people
  working.
- **A site Shared has moved on from** needs no rule of its own: the text at open is the
  conversion of the site as it was at open, rebuilt from the rows, so the three-way merge
  compares like with like.
- **A workspace that cannot be converted stops the whole run.** Nothing is written, the
  site's files included, and each such workspace is named with the file that stops it.
  `--discard-workspace <name>`, repeatable, discards that workspace in the same
  transaction and converts the rest, so losing work is always a choice someone made.
  Rejected: converting the rest and leaving the stuck ones for someone to notice.
- **The server refuses a workspace left behind.** Opening or merging a workspace whose rows
  name a `.toml` definition or a folder 0.94 no longer reads is refused, with a message
  naming `crombolo upgrade definitions`; discarding it is still allowed. The status check
  lists such workspaces. Rejected: a warning only, which still lets a merge write old files
  into the shared tree.

## Acceptance criteria

- [x] Upgrading a site with TOML definitions rewrites every open workspace's
      `workspace_file` rows, base and current, to the 0.94 layout, in the same run and
      transaction as the site's own files.
- [x] A TOML definition a workspace changed is converted to its TypeScript file at the
      place the site's own converted file lands, and its imports are written as the
      site's are.
- [x] A template a workspace changed at `components/<alias>.tsx` moves to where the site's
      own template for that type lands.
- [x] A workspace open across the conversion merges afterwards with only its own changes,
      proven by a test that opens a workspace on a TOML site, changes a type and a template
      in it, converts, and merges.
- [x] A workspace whose copy cannot be converted (a definition the site no longer has, a
      file that would land where another does) stops the command before anything is
      written, naming the workspace and the file. `--dry-run` reports the same.
- [x] `--discard-workspace <name>`, repeatable, discards that workspace in the same
      transaction as the conversion; a name that is no open workspace is refused.
- [x] A site whose files are already converted and whose workspaces were left, by 0.94.0
      or by a conversion made on a copy, has them converted by running the command again.
      Where the site's files no longer hold what a workspace needs, the command names the
      workspace and says to discard it.
- [x] `--dry-run` lists each open workspace and what would change in it, and opens the
      database for reading only.
- [x] The server refuses to open or merge a workspace whose rows name a `.toml`
      definition or an old folder, with a message naming `crombolo upgrade definitions`,
      and a status check lists such workspaces. Discarding one is still allowed.
- [x] Tests on SQLite and Postgres, the repair run among them.
- [x] The next release's upgrade notes in `docs/release-notes.md` (the 0.94.0 section is
      left as published, as story 531 decided) say which release converts a TOML site's
      workspaces, and `docs/schema-as-code.md`, "Converting a site", and
      `docs/packaging-and-upgrades.md` say what happens to them.

## Plan

1. **Rebuilding a workspace's sites** (`packages/cli/src/support/upgrade-workspaces.ts`):
   from a workspace's rows and their `file_blob` texts, write two temporary site folders,
   at open and now, each the site's own files with the rows' texts over them, and a row
   whose text is null as a file removed.
2. **Converting them:** `planConversion` over each folder, with the site's pages on
   templates, then the rows to write: for each path in either result, base from the first
   and current from the second, the class kept from the row it came from. A
   `ConversionError`, or two rows landing at one path, makes the workspace one that
   cannot be converted.
3. **The command** (`upgrade/definitions.ts`): the TOML branch opens the database through
   `withLayoutDb`, plans every workspace before writing anything, refuses where any cannot
   be converted and is not named by `--discard-workspace`, then in one transaction
   rewrites the rows, discards the named workspaces and applies the site's conversion.
   `--dry-run` reads only and lists each workspace and what would change in it.
4. **The repair run:** where the site has no TOML left but a workspace's rows still name
   `.toml` or an old folder, the same rebuild and conversion runs for that workspace,
   before the "Nothing to convert" answer. Where the site's files no longer hold what the
   workspace needs, it names the workspace and says to discard it.
5. **The server's guard** (`workspaces.ts`, beside `mergeRefusals`): one check of a
   workspace's rows for a `.toml` under `schema/` or an old folder, used by open and by
   merge, and by the status check's list.
6. **Tests**, on SQLite and Postgres: a workspace opened on a TOML site, a type and a
   template changed in it, converted and merged with only its own changes; a site that
   moved on after the workspace opened; a workspace that cannot be converted, with and
   without `--discard-workspace`; `--dry-run` writes nothing; the repair run on a site
   converted by 0.94.0; the server refusing to open or merge a workspace left behind,
   and allowing its discard.
7. **Docs:** the 0.94.0 upgrade notes, `docs/schema-as-code.md` ("Converting a site") and
   `docs/packaging-and-upgrades.md`, as in the criteria.

## Implementation

- `packages/cli/src/support/upgrade-workspaces.ts`: `planWorkspaces` rebuilds each open
  workspace's two sites from its rows alone, under `schema/` and `components/`, in a scratch
  folder under the site's `.crombolo/`, converts each (`planConversion`, then `planLayout`),
  and returns its rows: the text at open from the first, its own from the second, a changed
  row keeping the most its old rows asked of a merge. `which: 'left behind'` picks only
  workspaces holding a `.toml` definition or an old folder (the repair run).
  `applyWorkspaces` replaces those rows and discards the workspaces named, in the caller's
  transaction. Rebuilding from the rows alone, not over the site's files, is what lets the
  repair run work on a site already converted.
- `upgrade/definitions.ts`: both the TOML path and the repair run plan every workspace
  before writing; one that cannot be converted stops the command unless named by
  `--discard-workspace`; the site's files are written in the same transaction as the rows.
  `--dry-run` opens the database read-only (`withLayoutDb`'s `readOnly`). On the 0.93-layout
  path, `--discard-workspace` discards before the existing moves.
- `isOldLayoutKey` (`@crombolo/core`) and `WorkspaceFileRepository.leftBehind`: the one test
  of a workspace left behind. The server refuses it in `createWorkspaceScope` (open) and the
  merge routes (`LEFT_BEHIND`, naming the command); discarding goes through neither. The
  Workspaces health check lists them (`adapters/health.ts`, `docs/diagnostics.md`).
- `tests/upgrade-workspaces.test.ts`, on SQLite and Postgres: a workspace converted with a
  TOML site keeps only its own changes; a site that moved on after it opened; one that
  cannot be converted, discarded; a workspace left behind by 0.94.0 refused, converted by
  the repair run, then merged through the API with only its change; the command stopping,
  refusing an unknown name, its read-only dry run, `--discard-workspace` and a second run.

## Notes

Found while upgrading sites with TOML definitions and open workspaces from 0.92 to 0.94.
Until this ships, such a site has to have its workspaces merged or discarded first.
