# 689 — A site bundle carries its workflows whole

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** next
**Depends on:** 674

## Story

As someone moving a site with workflows between copies, I want its export to import cleanly and a
whole-site replace to keep or bring its workflows as the bundle says, so that approvals survive the
move.

## Context

Found 2026-12-20 while building story `684`, not investigated there:

- `site export` of a site holding workflow files produced a bundle that failed its integrity check on
  import ("bundle.json: integrity does not match the files"). 684's import tests export before the
  workflows are written to get round it.
- A whole-site replace removes workflow files the bundle does not carry.

Story `674` decided workflows "stay files, so they deploy with the code, travel in bundles". Also
seen again in 684's full runs: `tests/cli-spec.test.ts` failing with ENOENT on `docs/cli/clispec.json`
under load, after 676 made `cli:spec` write by rename.

## Decided

2026-12-20: a whole-site replace keeps the site's workflows its file does not carry and writes the
ones it does; removing a workflow stays an explicit act (the Workflows card, `crombolo workflows
remove`). Workflows a file carries are written through Main's workflow store, so story `674`'s rules
apply (its `onChange` reaching waiting workspaces).

## Acceptance criteria

- [x] An export of a site with workflows imports into another copy with them, integrity intact; a
      test on both databases, and 684's tests no longer work round it.
- [x] A whole-site replace writes the workflows its file carries and keeps those it does not; a
      changed workflow's `onChange` reaches a waiting workspace.
- [x] The cause of `cli-spec`'s ENOENT found and fixed, without weakening the test.
- [x] Release notes.

## Implementation notes

- **The cause of the integrity failure was not the Components port** (`site-file.ts` reads
  `components/` through its own port, which carries workflows). A site with workflow files and
  no schema definition files of its own takes story 427's path: the export writes its schema
  out of the database, workflows included, and adds the site's own `components/`, so each
  workflow was carried twice. The tarball held it once; the manifest listed it twice and the
  hash took it twice, so no import could match it. 684's test sites are of that kind.
- **Export:** `besideOwnFiles` (`site-schema.ts`) drops from the database's files any under
  `components/` the site has, and all its workflows when the site has workflow files of its
  own, before they are carried or given to the site, so `giveSchemaFiles` no longer writes the
  database's copy over the site's own workflow file. `planBundle` (`transfer/src/write.ts`)
  refuses a file carried twice (`<path> is carried twice`), so the next such slip fails the
  export rather than every import.
- **Replace:** `keepSiteWorkflows` (`bundle-sections.ts`) adds the site's workflow files the
  file lacks to what is carried, as the site's own, wherever a replace stages: the install,
  its check, and `replaceSchema`. `replaceSummary` leaves them out of the files that would go
  (the CLI's check and the remote `push-check`).
- **Through Main's store:** a replace always syncs the staged schema, which runs
  `syncWorkflows` and so `onChange` for pages and workspaces (674). An overlay import carrying
  a workflow file now syncs as one carrying a type does (`carriesTypes` in
  `bundle-install.ts`), where before it wrote the file and left the store to the next sync.
- **`cli-spec`'s ENOENT:** 676 made `cli:spec` rename a new file over each spec file. Run on
  the host beside a full run (as `bun run cli:spec` is after a CLI change), the suite's
  container sees the name gone for a moment through the bind mount: a probe reading a file
  in the container while the host renamed identical text over it 60 times missed it 13,355
  times in 15 s. `replaceFile` now leaves a file already holding the text alone; the test
  checks the same inode stays. Nothing in the suite itself writes `docs/cli`.
- **Found on the way:** the harness's sites left `stylesheetsDir`, `scriptsDir` and
  `publicDir` at their defaults, which resolve against the working directory, the checkout. A
  whole-site replace in such a test swapped the repository's own `scripts/` out (this story's
  first `onChange` test did, before it was fixed). `siteFolders` in `tests/support/harness.ts`
  puts them under the test's `siteDir`.

### Decisions taken (maintainer away)

- An overlay import (not a replace) carrying workflow files syncs the schema, so its
  workflows reach the store and their `onChange` applies at once; in production a changed
  workflow without a new schema version is refused as a changed type is.
- Where the site has workflow files of its own, the export carries none of the database's
  (even one the files lack): the files are the site's workflows.
- The harness change applies to every test that gives a `siteDir`.

### Words beyond the approved ones

- Export refusal (an internal error, not expected to be seen): `<path> is carried twice`.

### Tests

- `tests/site-bundle-workflows.test.ts` (both databases): an export with two workflows
  imports into a fresh copy, integrity intact, carrying each once as written; a site with no
  workflows as before; a replace from a file without the site's workflow keeps it (and the
  replace check lists no file going); a replace with a changed workflow writes it into the
  store; a bundle carrying a file twice is refused.
- `tests/workspace-requests.test.ts`: a whole site's file replacing Main's workflow with
  `onChange: 'withdraw'` withdraws the waiting workspace's request.
- `tests/kinds-in-main.test.ts`: 684's import tests export after the workflows are written.
- `tests/cli-spec.test.ts`: an unchanged spec file keeps its inode.
