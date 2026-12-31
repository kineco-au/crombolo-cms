# 1224 — A site in production starts again after a workflow is changed in Settings

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.117.1
**Depends on:** —

## Story

As somebody who hosts a site in production, I want it to start again after a workflow is changed in Settings, so that a save nobody was warned about doesn't take the site down at its next restart.

## Context

Found 2026-12-31. On a site with `development: false` and `schemaWritable: true`, a workflow saved in Settings answers 200. The next start fails: *schema sync refused: the definitions changed without a new version*.

**Why.** The start compares the hash of the site's definitions with the one the database holds, and workflows are part of it. `syncWorkflowFiles` (`packages/server/src/approvals-api.ts`) wrote the workflows to the database and left the hash as it was. A type, a language or the address options record it as they are saved.

A workflow turned on or off, deleted, or saved as its source used the same code and ended the same way. So did all of them removed as workflows are turned off. It has been so since workflows came, in 0.13.0: read in its code, not run there. The code is the same in 0.117.0 as where the tests failed.

## Implementation

- **`syncWorkflowFiles`** records the files' hash once the workflows are synced, under the lock the definitions' saves hold. The version isn't raised, as for a language.
- **`onlyWorkflowsChanged`** decides it: the files, with the workflows the database had before, must hash to what it holds. Another definition changed by hand since is left for the start to refuse, as before.
- **A site already stuck** is not let through by itself. The database holds only the old hash, which can't say whether a workflow or something else was changed. Its operator raises `version` in `schema/schema.ts`, or deploys with a newer revision; both are tried.
- **Files from before the save,** deployed at the same version and revision, are refused at the start, as they are after a type or a language is saved. 0.117.0 started with them, the workflow left in the database and still asked for. The refusal says to bring the file into the site's code first.

No command, setting or operation is added, and no migration.

## Acceptance criteria

- [x] A site in production starts again after a workflow is made, changed, saved as its source, turned off, turned off and on, deleted, or removed with all of them turned off. `tests/workflow-saved-then-started.test.ts`, a case for each.
- [x] A type changed by hand is still refused without a new version, though a workflow was saved after it.
- [x] A site an earlier release left stuck starts with its version raised in `schema.ts`, or with a newer revision, and a workflow saved then doesn't stop it again.
- [x] A site deployed with its files from before the save is refused, saying what to do, and starts with the workflow's file brought in. With a new version and no such file, the workflow is removed.
- [x] The tests fail before the change and pass after. Before, 8 of the 10 failed on SQLite; the hand-changed type, and a workflow turned off and on again, passed already.
- [x] The release notes say what the operator of a stuck site does.
