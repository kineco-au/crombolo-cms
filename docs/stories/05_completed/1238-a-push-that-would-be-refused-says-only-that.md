# 1238 — A push that would be refused says only that

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who pushes a workspace to another site, I want `crombolo workspace push` without `--yes` to say that the site would refuse it, and nothing else, so that I put right what is in the way before I send it.

## Context

Found 2026-12-31 while `1220` was built. The first push of a workspace to a site, without `--yes`, asks that site what it would do. Where the site would refuse it, the command printed the reason, and then went on as if it wouldn't:

```
  refused  "Notes": "Note" needs the document type "notePage", which this site does not have.
  would open "Notes" there, locked until opened to work in
  Nothing was sent: --yes sends it.
```

It ended with success (0), and `-o json` had no conflicts, so a script saw nothing of the refusal. A later push, to the workspace it is linked to, already answers `refused` (8).

**The other commands that say what they would do** were read for the same, and none prints both: `workspace pull`, `workspace publish`, `workspace open --from`, `changes stage`, and the imports, `site import`, `site apply` and `site deploy`.

## Plan

1. A failing test: a first push of a page whose type the other site doesn't have.
2. The reasons, then that nothing was sent, as `refused`, with the reasons in the JSON error as a later push has them.

**Commands.** `crombolo workspace push` is the one changed. **Operations.** None is added, and none does anything else than before.

## Acceptance criteria

- [x] A first push without `--yes` that the site would refuse prints each reason and that nothing was sent, and ends as `refused` (8). It says neither what it would open nor to add `--yes`.
- [x] With `-o json` the error has the reasons in `details.conflicts`.
- [x] Nothing is opened on the other site, and the two are not linked.
- [x] A push the site would take says what it did before.
- [x] The test fails before the change.

## Implementation

**The failing test first,** in `tests/linked-workspaces-cli.test.ts`, between two sites in folders. Before the change the command ended with 0, with the three lines above.

`#first` in `packages/cli/src/commands/workspace/push.ts` stops at a 409, which is what a site answers a check with only where it would refuse the change. With `--yes` the command is as it was.

It ran on SQLite, with the other tests of a push. It touches no query, so it wasn't run on Postgres.
