# 1120 — From the command line a change names a workspace and never publishes

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1148 (its step 5 only)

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

## Plan

**What is so today.** `--workspace` is on most commands (`workspaceFlag`, `kindFlags`, `pageFlags`), and a name no open workspace has **opens one** (`workspaceAsked`, `packages/server/src/command-place.ts`, story `669`). `--workspace main` means Main. `content blueprint new` and `remove` have no `--workspace`, though a workspace holds blueprints; nor have the dictionary's, which are `918`'s. Languages stay in Main (`946`). `--to-main` is on `content publish`, `unpublish` and `update`, `site import` and `site apply`. `content publish --workspace` is refused for a page there, as nothing is published alone.

1. **One place that answers which workspace:** `workspaceNamed(flags, { reading })` in `cli/src/support/in-workspace.ts`: the flag, else `CROMBOLO_WORKSPACE`, else a refusal, or Main for a read. It says where the name came from. Every command calls it, here and with `--profile`; the environment is read by the command line and never by the server. `main` still names Main for a read, over the environment, and is refused for a change.
2. **`--new`** on every command that changes something. `workspaceAsked` opens only where it is asked to, and the remote routes take the same option, so an older command line is refused for an unknown name and not surprised by a workspace.
3. **The flags that go.** `goneFlags` in `support/flags.ts`: `--publish`, `--to-main`, and a page's `--at` and other times are still parsed, hidden from help, and refused with what to write instead. `merge-at-once.ts` goes, with `--skip-workflows` on an import, whose way is `workspace publish --without-approval`.
4. **`content publish`** does what `content bring-back` does: a page that is down goes live with the workspace. For one that is live already, or made there, it says so and succeeds. `content unpublish` takes down there.
5. **`site import`, `site apply`,** and `site deploy` but for what is decided below: into the workspace named or, with none, a change with no workspace named after the import (`1148`). They end by saying which, with the line that publishes it: `workspace publish <name>`, or `changes publish <id>`. An import that needs an edit first is given a workspace by `changes edit`. Their `--publish` goes too: a page the file has live goes live with the workspace already, and one that is down here stays down and is named, with the `content bring-back` line. `toMain` in `Crombolo-Options` and in `importStager` is refused by the server. `start --bundle` on a site that has content does the same and needs `--owner`, as it does under the setting today; a new site's first content is written as now.
6. **The `workspace` commands:** the name is optional in `workspaceArg` and falls back to the environment, but not in `discard`. The `changes` commands of `1148` always want the change written. `--workspace` with the name of a change that has no workspace is refused, with the `changes edit` line.
7. **Words:** `packages/mcp/src/tools.ts`, `docs/`, the demo sites, scaffolds and seeds. About 20 files outside the command line name a flag. `tests/old-publish-flags.test.ts` reads them all; `docs/stories`, `docs/proposals` and the release notes' older entries are left out.

**Decided by the maintainer, 2026-12-30:** a command that writes a file in a developer's own folder (`types new`, `components new`, `assets new`, `forms new`) needs a workspace there too, and has a flag that makes one first. That is `--new` of step 2, the same on every command: `crombolo types new product --workspace "Shop" --new` opens *Shop* and makes the type in it. Where none is named, the refusal gives that line, with the command's own arguments. Publishing the workspace writes the file into the folder, where git sees it. A file written by hand is taken up as today.

**Decided by the maintainer, 2026-12-30:** `site deploy` is the one command that publishes what it makes. It makes a change with no workspace, publishes it and restarts the site, its content live with its types and code, and says the change's id. With `--workspace`, or `CROMBOLO_WORKSPACE`, it goes into that and stops, published by `workspace publish`, and nothing is restarted. Where a workflow covers it, it stops with the change waiting for approval, restarts nothing and exits with an error that says so. A CI job does it by the rights of its rule: it may publish a workspace of its own today (`remote-workspaces.ts`, `mayMerge`; read, not tried), so that is the first test. A conflict or a publish refused leaves the change, says its id, and exits with an error.

**Tests,** the first failing first: `tests/command-workspace.test.ts` (flag, environment, neither, `main`, a read, JSON, `--new`, each old flag), run both ways by `support/workspace-ways.ts`; `old-publish-flags.test.ts`; the integration files of each command, on both databases.

**What may break.** Every script that publishes by a flag stops with a sentence and writes nothing. A new command line against a 0.117.0 site: `--new` opens the workspace by its own request first, and an unknown name is looked up before anything is sent, as that site would open it.

**Order and size.** L. After `1126`'s helper. Only step 5 waits for `1148`: the rest can be built before it. It can be built beside `1121`, and before `1119`: until then the server still takes what older command lines send to Main.

## Acceptance criteria

- [ ] Every command that changes what a workspace can hold takes `--workspace <name>`: pages, media, Library items, blocks, blueprints, types, templates and code, and settings. A test goes through every command and fails for one that changes such a thing and doesn’t. The dictionary’s are `918`’s.
- [ ] Without `--workspace` the command uses `CROMBOLO_WORKSPACE`, and says in its output which workspace it wrote to. `--workspace` wins over it. With neither, the command is refused, with a sentence that gives both ways to name one.
- [ ] `crombolo workspace publish`, and the other `workspace` commands that take one name, use `CROMBOLO_WORKSPACE` where none is given. A command that deletes or discards a workspace always wants the name written.
- [ ] Commands that read go by the same rule, so a script reads back what it wrote: `--workspace`, else `CROMBOLO_WORKSPACE`, else Main. A read from a workspace taken from the environment says so, on the error stream where the output is JSON.
- [ ] `--publish` and `--to-main` are refused wherever they were taken, with a sentence that says what to write instead, not as a flag nobody knows.
- [ ] `crombolo content publish` and `content unpublish` change the page in the workspace named, and Main when it is published.
- [ ] In a site's own folder, `types new`, `components new`, `assets new` and `forms new` with no workspace named write nothing, and the refusal gives the line with `--workspace` and `--new` that works. With it the workspace is opened and holds the file, and publishing it writes the file into the folder. It is so in a project `crombolo init` has just made, too.
- [ ] `crombolo site import` lands in the workspace named and is published by `crombolo workspace publish`. With none named, by flag or environment, it makes a change with no workspace, says its id, and is published by `crombolo changes publish <id>`. `site apply` does the same.
- [ ] `crombolo site deploy` makes a change, publishes it and restarts, as a person and as a CI job, and the change can be undone. With a workspace named it stops there. Where approval is needed, or the publish is refused, nothing is live, nothing is restarted, and it exits with an error naming the change.
- [ ] A workspace named that doesn't exist is refused, saying how to make it, unless the command is given `--new`, which makes it.
- [ ] `crombolo workspace publish <name>` publishes it, as now.
- [ ] The guides, the templates, the demo sites' own scripts and the seeds of the test sites use the new forms, and none of them holds either flag. A test fails for one that does.
- [ ] Each command changed is tried in the integration tests, on SQLite and Postgres.
- [ ] No operation added: what a command did in Main it does in a workspace, and the pairs and sequences are moved in `1124`.
- [ ] Release notes, heading *Upgrading*, with each old form beside the new one, and `bun run generate`.
