# 1120 — From the command line a change names a workspace and never publishes

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** —

## Story

As a developer, I want every command that changes content to say which workspace it changes, and one command that publishes, so that a script can't publish by a flag I forgot it had.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

**Decided by the maintainer, 2026-12-30:** `--publish` and `--to-main` both go. “Publish operations should go through the publish command.”

| To do this | Command |
|---|---|
| Edit a page | `crombolo content update <page> … --workspace <name>` |
| Take a page down, or bring one back | `crombolo content unpublish <page> --workspace <name>`, `content bring-back` |
| Publish that work | `crombolo workspace publish <name>` |

**Decided by the maintainer, 2026-12-30:** a command takes its workspace from `--workspace`, and where that isn't given, from `CROMBOLO_WORKSPACE` in the environment. A script sets it once; nothing is kept on disk, so there is no current workspace to go stale. `crombolo workspace publish` with no name publishes the one in the environment.

`--to-main` is `packages/cli/src/support/merge-at-once.ts`, used by five commands. `content publish` in Main and `site import` straight into Main go with them.

## Acceptance criteria

- [ ] Every command that changes what a workspace can hold takes `--workspace <name>`: pages, media, Library items, blocks, types, templates and code, and settings.
- [ ] Without `--workspace` the command uses `CROMBOLO_WORKSPACE`, and says in its output which workspace it wrote to. `--workspace` wins over it. With neither, the command is refused, with a sentence that gives both ways to name one.
- [ ] `crombolo workspace publish`, and the other `workspace` commands that take one name, use `CROMBOLO_WORKSPACE` where none is given. A command that deletes or discards a workspace always wants the name written.
- [ ] Commands that read go by the same rule, so a script reads back what it wrote: `--workspace`, else `CROMBOLO_WORKSPACE`, else Main. A read from a workspace taken from the environment says so, on the error stream where the output is JSON.
- [ ] `--publish` and `--to-main` are refused wherever they were taken, with a sentence that says what to write instead, not as a flag nobody knows.
- [ ] `crombolo content publish` and `content unpublish` change the page in the workspace named, and Main when it is published.
- [ ] `crombolo site import` lands in a workspace, named or made for it, and is published by `crombolo workspace publish`.
- [ ] A workspace named that doesn't exist is refused, saying how to make it, unless the command is given `--new`, which makes it.
- [ ] `crombolo workspace publish <name>` publishes it, as now.
- [ ] The guides, the templates, the demo sites' own scripts and the seeds of the test sites use the new forms, and none of them holds either flag. A test fails for one that does.
- [ ] Each command changed is tried in the integration tests, on SQLite and Postgres.
- [ ] No operation added: what a command did in Main it does in a workspace, and the pairs and sequences are moved in `1124`.
- [ ] Release notes, heading *Upgrading*, with each old form beside the new one, and `bun run generate`.
