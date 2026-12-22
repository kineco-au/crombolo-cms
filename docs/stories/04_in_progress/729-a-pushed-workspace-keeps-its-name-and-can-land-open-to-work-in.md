# 729 — A pushed workspace keeps its name and can land open to work in

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 457, 658

## Story

As a developer sending my workspace to a shared site, I want it to arrive under its own name and,
when I ask, open for the team to edit, so that they find it and can work in it at once.

## Context

Asked for by another session, 2026-12-22, for a developer on a local site and a team on a shared
one whose Main takes changes only by a merge.

- `crombolo workspace push <name> --to` sends `GET workspaces/{key}/change` to
  `PUT changes?stage=true`. The workspace it opens there is named "Change: <name>"
  (`change-transfer.ts`), and is locked until someone holding *Apply changes* opens it to work in
  (story `457`).
- `crombolo workspace pull <name> --from` already lands its workspace editable
  (`changes?stage=true&editable=true`). A push has no such flag.

## Decisions

Taken 2026-12-22, each asked on its own:

1. **A staged change opens a workspace under its own name,** everywhere: a pushed workspace's
   name, or a change's own name for a site bundle or a change that is not a workspace's. No
   "Change:" prefix.
2. **A name an open workspace already has there is refused,** naming it, and nothing is staged.
   There is no `--as`: the developer renames their workspace and pushes again, with a new command,
   `crombolo workspace rename <name> <new-name>`, the command line's way to do what the back
   office's owner already does. Staging with `--into` replaces as today and is not refused.
3. **Who may land it open** is today's rule, already on the `changes` route: *Apply changes*, and
   *Install code* where it carries code.
4. **A workflow there** covers a workspace landed open as it covers any open workspace.

## Acceptance criteria

- [x] `crombolo workspace push <name> --to <site>` opens a workspace there under the workspace's
      own name; a staged bundle, or a change that is not a workspace's, under its own name.
- [x] A name an open workspace already has there is refused, naming it and pointing at
      `crombolo workspace rename`, and nothing is staged.
- [x] `crombolo workspace rename <name> <new-name>`, for whoever may rename it in the back office,
      refusing Main's name and a name another open workspace has; `-o json`; in the CLI reference.
- [x] `--editable` lands it open to work in, for someone holding *Apply changes* (and *Install code* for code). Anyone else is
      refused, naming the right, and nothing is staged. Without the flag it lands locked, as today.
- [x] The remote protocol's `changes` route takes the name and `editable` as the Management API's
      does, and a remote that cannot says so before anything is sent.
- [x] Without `--yes` the command says the name it would have and whether it would land open.
- [ ] Tests on SQLite and Postgres, of each refusal and of a site whose Main is merge-only.
- [x] `docs/workspaces.md`, `docs/changes.md`, `docs/remote-protocol.md`, the CLI reference and the
      release notes.

## Implementation

- **Named as the change is.** `stage` in `packages/server/src/change-transfer.ts` names a new
  workspace `stagedName(changes)`: one change's own name (a pushed workspace's change carries the
  workspace's name), its key where it has none, or "N changes"; the "Change:" prefix is gone. A
  site bundle staged from a site is still renamed to the workspace `into` names.
- **A name taken is refused.** `stage` takes `refuseTakenName`; with it, a new workspace's name
  that an open workspace already has, whatever its case (`WorkspaceRepository.openNamed`), returns
  `refused: true` and `nameTaken` before anything is opened or written. Only the `changes` route
  (`remote-changes.ts`) asks for it, in `?check=true` and in `?stage=true` without `into`, so a
  one-step apply, a site bundle from a site and staging `into` a workspace are as before. The
  route answers `name` (the check: the name it would open under; staging: the workspace's) and
  `nameTaken` in its 409. `editable=true` was already taken there (story 386) and still needs
  only the route's own rights, *Apply changes* and *Install code* for code (decision 3).
- **`changes-named`.** The `changes` route's capabilities add `changes-named`. `workspace push`
  (`packages/cli/src/commands/workspace/push.ts`) connects to the site there first and is
  refused, before it takes or sends anything, by a site without it: "… needs a newer crombolo to
  take a workspace under its own name." with "<site> has to be upgraded first."
- **`workspace push --editable`** sends `&editable=true`. The dry run lists what it would bring
  and says `would open "<name>" there, open to work in` (or `locked until opened to work in`);
  the send says `sent: "<name>" there, …`. A taken name fails (`refused`) with `A workspace
  called "<name>" is open there already, so nothing was sent.` and the hint `Rename yours and
  push again: crombolo workspace rename "<name>" <new-name>`. A 403 there (no *Apply changes*, or
  no *Install code* for code) fails as `auth` with the site's words naming the right; before, its
  body was read as a staging. `-o json` adds `name` and `editable`.
- **`workspace rename <workspace> <new-name>`** (`commands/workspace/rename.ts`) is
  `PATCH workspaces/{key} { name }` through the remote's workspace routes, the back office's own
  rename: its owner only, Main's name refused. The route (`workspaces.ts`) now also refuses a name
  another open workspace has, whatever its case, `Another open workspace is called "<name>":
  choose another name.` (400), for the back office too, whose rename box shows it. `-o json`:
  `key`, `name`, `was`.
- **A workflow there** (decision 4) needed nothing: a workspace landed open is an ordinary open
  workspace, and its merge goes through whatever covers it.
- **Not done:** no `--as` (decision 2). `workspace open` and a content command opening a
  workspace by `--workspace` do not refuse a name taken; only staging and renaming do.
- **Tests:** `tests/staged-name.test.ts` (the name, checked and staged; a name taken refused
  checked, staged and editable, with nothing staged, and `into` not refused; `editable=true`, and
  a writer without *Apply changes* refused naming it; Main merge-only, landed open, worked in and
  merged; rename refusing a taken name and Main's); `tests/workspace-cli.test.ts` (a push refused
  for a name taken there with the rename hint, `workspace rename` there, the dry run's words,
  `--editable --yes` landing open under its name, rename refused there); `tests/remote.test.ts`
  (the capability); `tests/integration/workspace-cli.integration.ts` (a push to a running site
  keeps its name, locked). Tests that staged one change twice while the first was still open
  (story 436's in `change-transfer.test.ts`, the pre-0.102.0 folders one in
  `blueprint-folders.test.ts`) now rename the first, as decision 2 asks.
