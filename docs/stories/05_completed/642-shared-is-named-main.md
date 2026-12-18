# 642 — Shared is named Main

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 1.0
**Depends on:** —

## Story

As an editor, I want the workspace everyone works from to be called Main, so that I don't
mistake it for a workspace someone has shared with me.

## Context

The workspace that holds what the site serves is called **Shared** (story `447`). Since any
workspace can be shared with people and groups (`376`, and translation jobs in `600`), "Shared"
reads as one of those rather than the site's own. Decided 2026-12-18 to rename it **Main**:
workspaces are merged into Main, as a branch into `main`, and it says nothing of who sees it or
whether it is published.

It lands before `618`, which writes down what 1.0 promises: the workspace's key, the API's flag
and the command line's `--against` value are all names that promise would hold.

**Where the name is today, read 2026-12-18:**
- `SHARED_VIEW` and the refusals in `packages/server/src/workspaces.ts`: its name, description and
  about fifteen messages ("Shared cannot be renamed…").
- Its key, `SHARED_WORKSPACE_KEY = 'shared'` (`packages/data/src/repositories/workspaces.ts`), sent
  as the `crombolo-workspace` header and in workspace routes; `shared: true` on it in the
  workspace list.
- `crombolo workspace diff --against shared|base`, and the CLI's messages.
- The back office, mostly through the name the server gives it, and a few checks of its key
  (`comments-state.js`).
- About 1,000 mentions in `docs/` and the demo site's pages, and messages checked in about 80
  test files.

## Decisions

1. **Main**, chosen over Live (it holds drafts too), The site (clashes with the Site section) and
   Everyone's.
2. **The old names go now, before 1.0 is promised** (asked 2026-12-18): the key `shared` in the
   `crombolo-workspace` header, routes and Main's own address, `--against shared`, `shared: true`
   in the workspace list, and the exports `SHARED_WORKSPACE_KEY` and `SHARED_VIEW` are all
   replaced, not kept beside the new ones. An older `crombolo` or a script that names `shared` gets
   an unknown workspace until updated; the release notes say so. The sign-in hand-off token's
   internal `workspace: 'shared'` claim is never shown and stays, so tokens issued before the
   upgrade still work.
3. **A workspace already called Main is renamed by the upgrade:** a migration renames any
   workspace named Main, in any case, to "Main (2)" (then "Main (3)", and so on, if taken), and
   from then on opening or renaming one to Main is refused, saying why.

## Where it is

Done 2026-12-18.

- **The key and name:** `MAIN_WORKSPACE_KEY = 'main'` and `MAIN_VIEW` (`name: 'Main'`,
  `main: true`) in place of the old ones; the back office's `MAIN` in
  `@crombolo/backoffice-host/workspace`. A tab that kept `shared` from before is read as Main; the
  sign-in hand-off's internal `workspace: 'shared'` claim is unchanged, so links issued before
  still work.
- **Refusals:** the diff routes take `against=main|base` and refuse anything else; opening or
  renaming a workspace to Main is refused with "Main is the site's own workspace: choose another
  name."
- **Migration 137** `RenameWorkspacesCalledMain` (0.104.0): renames a workspace called Main to
  "Main (2)" or the next number free, and moves Main's page errors in `workspace_error` from
  `shared` to `main`. It reads the names to number them, so it is listed with the steps whose SQL
  cannot be planned ahead (`tests/migrations.test.ts`). Undone in every rewind.
- **Words:** Main in the server, the Management API's refusals, the merge planner, schema sync, the
  back office, the CLI (`(main)` where a command says where it acts), the docs and the demo's
  pages. Shared code, shared with someone and shared by all languages are unchanged. Old release
  notes and completed stories keep the old name.
- **Tests:** `tests/main-workspace.test.ts`; about twenty files updated. The full SQLite suite,
  integration (130) and the Postgres files for workspaces and the migrations' rewinds pass. The
  browser test `workspace-code.browser.ts` is updated but was not run.
- **Not tested on its own:** `crombolo workspace diff --against shared`, which the command takes
  as an environment's name and fails for want of one; the server's refusal of `against=shared` is
  tested.

## Acceptance criteria

- [x] The back office, the command line, the API's messages and the docs call it Main wherever
      they called it Shared, and nothing calls it Shared.
- [x] Its key is `main` in the `crombolo-workspace` header, every workspace route and its own
      address; `shared` names no workspace.
- [x] The workspace list marks it `main: true`, with no `shared` flag.
- [x] `crombolo workspace diff --against main|base`; `shared` is refused as an unknown value.
- [x] `MAIN_WORKSPACE_KEY` and `MAIN_VIEW` are exported in place of `SHARED_WORKSPACE_KEY` and
      `SHARED_VIEW`.
- [x] A migration renames a workspace called Main (any case) to "Main (2)", or the next free
      number, and is undone in every test rewind; opening or renaming one to Main is refused.
- [x] Other meanings of "shared" are left alone: shared code, shared with someone, shared by all
      languages.
- [x] Unit tests on SQLite and Postgres for the key, `shared` refused, the list's flag, the
      migration, the refusal of Main, and `--against`; the CLI reference updated (`bun run cli:spec`).
- [x] The release notes say what was renamed, list the migration, and tell an operator to update
      scripts and extensions that name `shared` or import the old exports.
