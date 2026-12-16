# 627 — A page changed in a named workspace from the command line

**Epic:** P — The command line · **Priority:** should · **Size:** M
**Depends on:** —

## Story

As a developer, I want `crombolo content` to change pages in a workspace I name, so that I can open
a workspace, change it, check it and merge it without leaving the command line.

## Context

Written 2026-12-16, from story `613`, whose walkthrough *Work in a workspace* had to send its reader
to the back office to make a change.

- **The commands around it exist.** `crombolo workspace` opens, compares, checks and merges one
  (story `386`). Only `commerce match` writes into one by name (story `575`).
- **The writes exist.** `siteDocumentOperations` takes a workspace. The command line's own reads do
  not: a path is found among Shared's pages, so one made in a workspace is not found.
- **`CROMBOLO_WORKSPACES_REQUIRED=true` has the same fault.** A change goes into the person's own
  workspace, and a page made there cannot then be named by its path.

## Decisions

Settled from what the CLI and the back office already do:

1. **`--workspace <name>` on every command that reads or writes a page:** `show`, `new`, `update`,
   `publish`, `unpublish`, `unschedule`, `move`, `copy`, `sort`, `delete` and
   `block add|update|move|remove`. A page could not be copied in a workspace at all, so that is built
   here too (the maintainer, 2026-12-16), for the back office as well.
2. **Pages only.** With a Library item it is refused, as is the Library's own `content menu`.
3. **Who may:** the person signed in has to be in the workspace, as in the back office. Nobody signed
   in is the site's operator, who may use any. A merged workspace is not found, and one staged from
   another site is refused until it is opened to work in.
4. **`shared` names Shared,** as it does for `crombolo workspace`.
5. **This folder's site only.** With `--profile`, `--for-approval`, or `show --references`, which
   reads Shared's, it is refused.
6. **Publishing in a workspace** publishes its copy, which is what its merge takes live. Approvals
   are asked by the merge, so none is asked here.
7. **Where the site requires a workspace, every command above uses the person's own** when none is
   named (the maintainer, 2026-12-16). Only `new`, `update` and `block` did; the rest changed the
   live site. Chosen over refusing them until one is named, and over leaving them.

**Found on the way:** a page moved in a workspace and moved back kept its first move waiting, so the
merge moved it, whichever way it was moved. Moving it back now takes the waiting move away, for media
too.

## Acceptance criteria

- [x] Each command above changes the page in the workspace named and leaves Shared as it was.
- [x] A page made in a workspace is found there by its path, and pages can be made under it.
- [x] Where the site requires a workspace, each command uses the person's own when none is named.
- [x] What a command says names the workspace, and its JSON carries `workspace`.
- [x] An unknown, merged or staged workspace, one the person is not in, and a site with workspaces
      off are refused, each with its reason and exit code.
- [x] `commerce match --workspace` finds its workspace by the same rules.
- [x] *Work in a workspace* makes its change with the command, and its test follows it.
- [x] `docs/workspaces.md`, the command reference and the release notes say so.
- [x] A page is copied in a workspace, from the command line and the back office.

## Built

2026-12-16.

- **The flag** and its rules are in `packages/cli/src/support/in-workspace.ts`: `workspaceFlag`,
  `workspaceHere` (the one named) and `workspaceForPages` (that, or the person's own where the site
  requires one). `pages.ts`, `tree.ts`, `publish.ts` and `commerce match` share them.
- **Reads know a workspace:** `resolveNodeRef`, `namedPath`, `pageReader`, `pageShown`,
  `siteValueRefs` and `schemaLookup` take one, over `NodeRepository.childrenNamed`, `childNames` and
  `descendants`.
- **Copying** reads the branch before it writes any, so a page copied below itself does not copy its
  copy, and leaves out what the workspace deletes. The API runs `PostDocumentByIdCopy` in the
  workspace its header names.
- **Tests:** `tests/content-workspace-cli.test.ts`, with cases in `content-pages`, `workspaces`,
  `workspaces-api` and `workspace-media`, and the walkthrough followed in `cli-site.integration.ts`.
  Unit and integration suites passed on SQLite and Postgres.
