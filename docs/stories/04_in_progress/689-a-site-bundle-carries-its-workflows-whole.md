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

## Acceptance criteria

- [ ] An export of a site with workflows imports into another copy with them, integrity intact; a
      test on both databases, and 684's tests no longer work round it.
- [ ] A whole-site replace leaves the site's workflows as the bundle has them: its own written, and
      what it does not carry kept unless the replace is told to remove them, as with other code;
      the decision recorded here.
- [ ] The cause of `cli-spec`'s ENOENT found and fixed, without weakening the test.
- [ ] Release notes.
