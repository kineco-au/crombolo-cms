# 1064 — A revert cut short between its pages and its files is finished

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.117.0
**Depends on:** 1041

## Story

As someone running a site, I want a revert that was cut short to be finished or taken back when the site starts, so that no page is left without its type.

## Context

Read in the code by the builder of `1041`, 2026-12-29. Not tried.

`crombolo site revert` puts the content back in one transaction (`revertRun`) and the files, types and dictionary after it (`revertSections`). A server or command killed between the two leaves pages out of the recycle bin with their types still gone, until that revert is itself reverted. Publishes that are cut short are already recovered at the next start (`recoverPublishes`).

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A revert killed at each step between the two is finished at the next start, or by running the same command again, and says so.
- [x] `crombolo content check` names a page left without its type.
- [x] No operation is added, so nothing joins the pairs and sequences of 938.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

The fault holds. `tests/revert-cut-short.test.ts` kills the process that undoes an import (`tests/support/stops-reverting.ts`, and `tests/support/stops-command.ts` for the command) at each step. Before the fix the site was left with
its pages back and its types gone; the same command answered “is reverted, so there is nothing to put back”, and with `--last` “Nothing to revert.”

- **One way in.** `revertImport` (`packages/server/src/revert-import.ts`) puts back the content and then everything else, for the command, the remote and both parts of the back office that undo an import.
- **What is noted.** The content's transaction writes a note in `key_value` (`Crombolo.RevertToFinish:<run>`, `revert-progress.ts`). The import's folder says which steps are done (`reverting.json`), and what was asked before the
  steps changed it: whether the definitions still stood, and which words to keep. Each step bears being done twice.
- **Who finishes it.** A server as it starts, beside `recoverPublishes` and under the same lock, or the same command, which says so and undoes nothing else. The schema lock is held from before the note is there until the files are back, so on Postgres
  a server that starts meanwhile waits.
- **`content check`** already names a page without its type; the test asks it after the first kill.
- **A limit.** A revert whose import's folder isn't on the server that starts is left for the one that has it, and said in the log.

No operation is added, so nothing joins the pairs and sequences of `938`. Run on SQLite and Postgres with every test of an import, a replace and an undo.
