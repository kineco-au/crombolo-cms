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

- [ ] `crombolo workspace push <name> --to <site>` opens a workspace there under the workspace's
      own name; a staged bundle, or a change that is not a workspace's, under its own name.
- [ ] A name an open workspace already has there is refused, naming it and pointing at
      `crombolo workspace rename`, and nothing is staged.
- [ ] `crombolo workspace rename <name> <new-name>`, for whoever may rename it in the back office,
      refusing Main's name and a name another open workspace has; `-o json`; in the CLI reference.
- [ ] `--editable` lands it open to work in, for someone holding *Apply changes* (and *Install code* for code). Anyone else is
      refused, naming the right, and nothing is staged. Without the flag it lands locked, as today.
- [ ] The remote protocol's `changes` route takes the name and `editable` as the Management API's
      does, and a remote that cannot says so before anything is sent.
- [ ] Without `--yes` the command says the name it would have and whether it would land open.
- [ ] Tests on SQLite and Postgres, of each refusal and of a site whose Main is merge-only.
- [ ] `docs/workspaces.md`, `docs/changes.md`, `docs/remote-protocol.md`, the CLI reference and the
      release notes.
