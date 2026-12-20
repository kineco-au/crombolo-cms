# 690 — A deploy declares its import before the restart

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** next
**Depends on:** 685

## Story

As a host that places a site's new files, restarts onto them, then imports the content that needs
them, I want the files the restart finds recorded in that import's change, so that reporting it
served covers them, as story `685` does when the import comes first.

## Context

Reported 2026-12-20 by the integration that reported `685`. Story `685` marks an import's run
pending, so the next start-up files what it finds into that run. A host whose deploy runs:

1. place the new site files (the schema may be placed early);
2. restart the servers onto the new code;
3. once they serve, import the bundle with the content (which uses the new types and templates);

restarts before any run exists, so the boot sync still records the files as "Changed outside the
back office", and pages of those types wait for a change the host never reports.

## Decided 2026-12-20

**The deploy declares the run first:** a step before the restart, `crombolo changes expect <bundle>`
(and the same on the remote protocol), records a pending run named by the bundle's id; the boot
sync files what it finds into it, and the import of that bundle fills the same run and its change.
An expected run never imported stays pending until the next import or until cancelled
(`crombolo changes expect --cancel`), and `crombolo changes list` shows it. Not "stage", which
`crombolo changes stage` already means. Not the import adopting what came before it, which guesses.

## Acceptance criteria

- [x] The report's order reproduced in a test on both databases: files placed, the step of the
      decision, restart, import, the import's change reported served, a page of a changed type
      published, and its `Change.Needs` empty and never naming "Changed outside the back office".
- [x] `685`'s order (import, then restart) still works; an outside edit with nothing expected is
      still `outside` and held back.
- [x] The command, its remote route and its CLI coverage, per the decision; `docs/changes.md`,
      `docs/remote-protocol.md`; release notes.

## Built (2026-12-20)

- **The expected run** (`ChangeRepository.expect`/`expected`/`endExpected`, status `expected`
  on `content_transfer_run`, `EXPECTED`): a run of kind `bundle` whose `bundle_id` is the
  bundle's, so the changes list and the served view know it by that id. No migration: the
  status is a new value of an existing column.
- **Start-ups file into it** (`pendingRun` in `site-files.ts`): a start-up's reconcile, or the
  deploy step's `types sync`, takes an import's pending run first, then the expected one, which
  stays expected across restarts.
- **The import fills it** (`importBundle` asks `TransferRunRepository.expectedFor` the bundle's
  id; `start` updates an expected row rather than inserting), then marks it pending for the
  next restart as story 685 does. After any import, a run still expected, another bundle's, is
  ended (`cancelExpected`).
- **Ending it** (`--cancel`, `DELETE`, another bundle declared, the next import): what it holds
  becomes an `outside` change, "Changed outside the back office", made by the server; a run
  holding nothing is removed.
- **Remote:** `PUT <api>/environments/{id}/changes/expected` with `{ "bundle": "<bundle id>" }`
  answers `{ id, bundle }`; `DELETE <api>/environments/{id}/changes/expected` answers
  `{ cancelled }` (`remote-changes.ts`), level `all` and `Crombolo.Remote.ApplyTypes`, taken
  on a locked site.
- **CLI:** `crombolo changes expect <bundle>` (a package directory or `.tgz`, read for its id)
  and `crombolo changes expect --cancel`; `--profile`/`--env` call the routes. `crombolo
  changes` prints an expected run as `expected <bundle id>`.
- **Tests:** `tests/expected-import.test.ts` (both databases): the report's order (files placed,
  `PUT changes/expected`, restart, import, its change reported served, a page of the type
  published, `Needs` empty and never "Changed outside the back office"); expected through two
  restarts and cancelled into an `outside` change, held back; another bundle declared and the
  next import ending the wait; the routes refused to a writer and without a bundle. Story 685's
  order and an outside edit with nothing expected stay covered by
  `tests/served-after-import.test.ts`. `tests/workspace-cli.test.ts`: the command, the list
  and `--cancel` from the real command line.
- **Docs:** `docs/changes.md` ("An import declared before the restart"),
  `docs/remote-protocol.md` (Changes), release notes.

### Decisions taken

- **`crombolo changes` is the list** the decision calls `changes list`: there is no `list`
  subcommand, and `changes <id>` takes its argument as a change.
- **The local command opens the database, not the site.** Every other `changes` command starts
  the site in its process, whose start-up reconcile would record files already placed as
  outside before the run existed; the hosted path calls the route.
- **One expected run at a time;** declaring another bundle, or importing one, ends the earlier
  wait. Ended, its files are an `outside` change rather than lost, so an edit it caught is
  still held back.
- **Permission:** level `all` and `Crombolo.Remote.ApplyTypes`, as the import of a site's
  structure needs: declaring files as an import's is part of a deploy.
- **The import's time** is the run's `started_at` once filled, as any import's run.
- **The pre-import reconcile is unchanged:** files changed while the site runs, before the
  import, are still `outside`; only start-ups take the expected run (story 685's rule).

### Text beyond the approved words

- CLI: `expecting <bundle> (change <id>)`, `cancelled <id>`, `nothing was expected`,
  `expected <bundle id>` in `crombolo changes`; usage "Name the bundle to expect, or --cancel,
  not both."; the summary, description and flag summaries.
- Remote problems: 400 `bundle-required` "Name the bundle by its id, as bundle"; 403
  `forbidden` "You may not declare an import here".
