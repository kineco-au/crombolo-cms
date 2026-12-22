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

Open, to be asked before building:

1. **The name there:** the workspace's own (proposed), for a push; "Change: …" kept for a change
   that is not a workspace's. Or its own name everywhere.
2. **A name already taken there:** refused, naming it, with `--as` to give another (proposed); or a
   number added.
3. **Who may land it open:** whoever may open a staged workspace to work in today, *Apply changes*
   and *Install code* where it carries code (proposed); or anyone who may open a workspace there.
4. **Where a workflow covers it there:** landed open, it is sent for approval by its members as any
   workspace is (proposed).

## Acceptance criteria

- [ ] `crombolo workspace push <name> --to <site>` opens a workspace there under the workspace's
      own name, per decision 1; `--as <name>` gives another.
- [ ] Per decision 2, what a name already taken answers.
- [ ] `--editable` lands it open to work in, for someone allowed per decision 3. Anyone else is
      refused, naming the right, and nothing is staged. Without the flag it lands locked, as today.
- [ ] The remote protocol's `changes` route takes the name and `editable` as the Management API's
      does, and a remote that cannot says so before anything is sent.
- [ ] Without `--yes` the command says the name it would have and whether it would land open.
- [ ] Tests on SQLite and Postgres, of each refusal and of a site whose Main is merge-only.
- [ ] `docs/workspaces.md`, `docs/changes.md`, `docs/remote-protocol.md`, the CLI reference and the
      release notes.
