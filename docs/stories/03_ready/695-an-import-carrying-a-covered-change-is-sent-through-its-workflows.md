# 695 — An import carrying a covered change is sent through its workflows

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.106
**Depends on:** 457, 664, 665, 669, 684

## Story

As someone relying on approval workflows, I want an import that carries a covered change to go
through those workflows like any other change, so that nothing it brings is dropped and nothing goes
round the approvals.

## Context

Asked 2026-12-20, before 0.106 is cut, so that no release ships the behaviour it replaces. Story
`669` (pages), extended by `684` (media, the Library, types and code, settings), decided that a
bundle install or site import leaves covered items out and lists them (`leftOut`), writing the rest
to Main, and that a change file applied as it came is refused, naming the workflow. An
administrator's `--skip-workflows` / *Skip the workflows* writes them to Main without approval. So
an import either drops the covered content or goes round the approvals.

What it needs exists: a bundle or change staged into a workspace (stories `399`, `457`) is held
read-only and merged or discarded whole, and a staged workspace can be sent for approval (`664`,
`workspace-requests.ts` reads `stagedChanges`), where each covering workflow runs on the items it
covers, a send-back returns all of it and the last approval merges it.

## Decided 2026-12-20

Each asked on its own:

1. **The whole import is held.** An import carrying anything covered is staged whole into a
   workspace, uncovered changes included, and Main is unchanged until the last approval merges it.
   An import carrying nothing covered writes to Main as today.
2. **Every import takes this path:** `crombolo site import` and `site apply` (local and
   `--profile`), the back office's import on the Changes dashboard, `start --bundle` on a site that
   is not starting for the first time, and a change applied as it came (`changes apply`, or a staged
   change merged directly) that no workflow let through where it was made, today refused. **An administrator can write it to Main instead,** never by default: the existing
   `--skip-workflows` / *Skip the workflows*, added where a path lacks it, audited as today.
3. **Locked by default, editable on request.** The workspace is staged as `457`'s are: nothing is
   edited in it, so what is approved is what the import brought. `--editable` at import, or *Make
   editable* afterwards (`POST <plugin>/api/workspaces/{key}/editable`), makes it an ordinary
   workspace, after which `665`'s rules apply to its sender as to any other.
4. **The import's rights stand in.** Whoever may run the import (*Apply changes*, and *Install code*
   where it carries code) may send its staged workspace: those rights stand in for the uncovered
   part, as when an import writes to Main, and approval stands in for the covered part. Nothing can
   be done this way that importing could not already do.
5. **`start --bundle` names the owner.** A start whose bundle carries covered items needs
   `--owner <user>`, who owns and sends the workspace; without it the start refuses, saying so and
   naming `--owner` and `--skip-workflows`. A site's first start still writes its content whole.

6. **Main merge-only counts as covering everything** (asked 2026-12-20 with the setting
   `CROMBOLO_MAIN_MERGE_ONLY`, built just before this story): with it on, every import that would
   write to Main is staged and sent as if everything it carries were covered; if no workflow covers
   anything in it, its workspace is not sent for approval but left for its owner to merge. `--skip-workflows`
   does not get past the setting, as no override does today.

Taken as the default, not asked:

- **The workspace:** `--workspace <name>` names it; without it a new one is opened, named after
  the import (its file or site and the date), owned by whoever ran it. Naming an existing workspace
  stages into it only where staging allows today (`658`: one that is yours and still staged).
- **The request** is sent at once, with a note naming the import, and appears in the Inbox as any
  other.
- **Unchanged** (`684` decision 5): syncing files already on disk, pushes, the site's own code and
  workflow files stay outside coverage; member types stay out of changes (`680`). A change a
  workflow let through where it was made, applied on a locked site (`598`, `676`), is applied as
  today and not sent for approval again.
- **`leftOut` goes:** the command line's text and `-o json` name the workspace and request instead
  (`workspace`, `request`); the release notes say so, as a change from `669` and `684`.

**The back office's import** (artboard 31 on the [design board](https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8),
approved 2026-12-20): under *Workflows cover these*, "The import goes into a workspace and is sent
for approval.", a *Workspace* name field and an *Editable* checkbox, *Skip the workflows* for an
administrator (ticked, the workspace fields go, "Everything is written to Main without approval.",
and the button reads *Import*), and *Send for approval*. After it: *Sent for approval*, "<workspace>
is waiting for <workflows>. Main is unchanged until it is approved.", and *Open the workspace*.

## Plan

To be read from the code at the start of the build: where each path decides `leftOut`
(`bundle-install.ts` `coveredOf`/`leftOutOfChange`, `support/left-out.ts`, `site/import.ts`,
`site/apply.ts`, `support/remote-apply.ts`, `support/serve.ts` for `start --bundle`, the changes
dashboard's import), and how `changes/from-site` and `PUT changes?stage=true` stage into a
workspace, so each path stages through that one way and then sends.

## Acceptance criteria

- [ ] Each path in decision 2, carrying a covered page, media item, Library item or covered file,
      stages the whole import into a workspace (new, or named with `--workspace`) and sends it for
      approval; Main is unchanged until the last approval merges it.
- [ ] Each covering workflow runs on the items it covers; a send-back returns the workspace, still
      locked; *Make editable* or `--editable` opens it to work in; approval merges all of it.
- [ ] An import with nothing covered writes to Main as today; `--skip-workflows`, an administrator's
      only, writes everything to Main, audited, on every path.
- [ ] `start --bundle` with covered items and no `--owner` refuses, naming both flags; with it, the
      owner's workspace is sent.
- [ ] The sender needs the import's rights, not `665`'s per-change checks, while the workspace is
      staged; once editable, `665`'s.
- [ ] The command line's text and `-o json` name the workspace and request; `leftOut` is gone; the
      back office's import says the import was sent for approval and links the workspace (design
      approved first).
- [ ] Tests on both databases for each path; `docs/workflows.md`, `docs/workspaces.md`,
      `docs/changes.md`, `docs/content-transfer.md`; `cli:spec`, `build:template`, `api:snapshot`;
      release notes noting the change from `669` and `684`.

## Out of scope

- Changing what a workflow covers, or an administrator's merge without approval (`672`).
