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

- [x] Each path in decision 2, carrying a covered page, media item, Library item or covered file,
      stages the whole import into a workspace (new, or named with `--workspace`) and sends it for
      approval; Main is unchanged until the last approval merges it.
- [x] Each covering workflow runs on the items it covers; a send-back returns the workspace, still
      locked; *Make editable* or `--editable` opens it to work in; approval merges all of it.
- [x] An import with nothing covered writes to Main as today; `--skip-workflows`, an administrator's
      only, writes everything to Main, audited, on every path.
- [x] `start --bundle` with covered items and no `--owner` refuses, naming both flags; with it, the
      owner's workspace is sent.
- [x] The sender needs the import's rights, not `665`'s per-change checks, while the workspace is
      staged; once editable, `665`'s.
- [x] The command line's text and `-o json` name the workspace and request; `leftOut` is gone; the
      back office's import says the import was sent for approval and links the workspace (design
      approved first).
- [x] Tests on both databases for each path; `docs/workflows.md`, `docs/workspaces.md`,
      `docs/changes.md`, `docs/content-transfer.md`; `cli:spec`, `build:template`, `api:snapshot`;
      release notes noting the change from `669` and `684`.

## Implementation (2026-12-20)

- **One way in:** `installBundleContent` decides, before any backup: anything `coveredOf` finds
  (pages, media, Library items, files, as 669 and 684 read them), or `mainMergeOnly`, and no
  administrator's skip, hands the import to its `stage` hook. The hook is `import-staging.ts`
  (`createImportStaging`, built in `server.ts`, on `ServerHandle.importStaging`): it stages the
  bundle's payload with `stageSite` (`asImport`: measured from Main now, nothing remembered as a
  source's base, no earlier staging discarded), honours the import's answers (`leftByAnswers`:
  whole items kept or left out, fields kept), opens it with `--editable`, and sends it
  (`sendOrLeave`). Without a hook such an import is refused, so nothing writes covered items to
  Main by accident. `leftOutOfChange`'s left-out files (story 492) are another thing and stay.
- **Paths:** `site import` and local `site apply` pass `localStager` (`cli/src/support/import-staging.ts`),
  a server in the command's own process made only when staging is needed; `site apply --profile`
  sends `workspace`/`editable` in `Crombolo-Options` to the remote's `bundles` route, which passes
  its stager; the Changes dashboard's `transfers/<id>/import` passes its; `start --bundle` passes
  one as `--owner`, and its content-only bundles call it directly; `PUT changes` sends through
  `ChangeTransfer`'s `sendStaged` instead of merging.
- **Decision 4:** `WorkspaceRequests.sendable` now lets a locked staged workspace be sent where
  `mayStage` (server.ts `importRights`: "Apply changes", and "Install code on this site" where
  its files carry code) says so, and `checkedMerge` asks the same in place of `mergeRefusals` and
  `fileRefusals` while it is locked, at the send's rehearsal and at the last approval's merge.
  A locked one merges under its staged change's key.
- **Tests:** `covered-cli.test.ts` (site import and apply, `--workspace`, `--editable`,
  `--skip-workflows`), `transfer-dashboard.test.ts` (sent, approved and merged with a kept field;
  sent back still locked, sent again, made editable; Editable; skip), `remote-apply.test.ts`
  (`--profile` staged and sent; merge-only left for its owner), `cli-seed.test.ts` (`start
  --bundle` refused without `--owner`, staged with it, not staged again), `approvals-per-workspace.test.ts`
  (`PUT changes` sent on a site that is not locked), `kinds-in-main.test.ts`, the workflow
  integration files, and `import-sent-words.test.ts` for the dashboard's words.
- No migration.

### Decisions taken (defaults, and where the code settled one)

- **Covered as approval reads it.** Whether to stage is decided as 669/684 read coverage, then
  the staged workspace's own coverage (`workspaceCoverage`) is asked; where no workflow would
  approve anything in it (a draft whose publishing nothing covers), it is discarded and the
  import written to Main as one nothing covers. Otherwise a `site apply` without `--publish`
  would be held in a workspace nobody could send.
- **An import's merge findings are accepted as it is sent** (e.g. "Publishing … also publishes
  changes made to it in Main that were not published"): an import writes what it brings, and
  sending would otherwise be refused.
- **The import's answers are honoured** in the staged change: an item kept or left out is not
  staged, a field kept is Main's. Other answers (`take-bundle`) are what staging does anyway.
- **Publishing:** without `--publish` nothing is published by the staged change; with it a page
  the bundle has published is; nothing is taken down (as `importBundle`).
- **Main merge-only and `--skip-workflows`:** the skip is ignored rather than refused: the import
  is staged as without it (the dashboard offers no skip there).
- **A locked staged workspace may be sent by anyone with the import's rights**, not only imports'
  workspaces: a change staged from another site is an import too (decision 2).
- **Workspace name** without `--workspace`: "<label or package>, <d Mon yyyy>", e.g. "replace from
  site.tgz, 20 Dec 2026"; the dashboard prefills its *Workspace* field with the same.
- **Request note:** "Imported from <label or package>".
- **Send refused** (e.g. a stage nobody can approve): the workspace stays staged and the refusal
  is said (`notSent`), rather than discarding what was staged.
- **`start --bundle` restarts:** a bundle staged and still open ("waits in <workspace>"), or
  staged and merged, is not staged again (`change_source_staged` records `import:<bundle id>`).
- **On a locked site, a change applied as it came that a workflow there covers and none let
  through** is now sent for approval from its locked workspace (decision 2) rather than refused
  with 409 as story 669 had it; `approvals.test.ts` says so.
- **What no change carries** (the site's own `code/`, public files) is said as `not staged
  <path>`; a staged replace never deletes a workflow or member type file.

### Text beyond the approved words

- Command line: "Nothing to import: this site has it already.", "<workspace> holds the import.
  Main is unchanged until it is merged." (merge-only, or not sent), "not staged <path>", "<bundle>
  waits in <workspace>", the `start --bundle` refusal ("… carries what a workflow covers, so it goes
  into a workspace sent for approval. The site has not started." with the hint naming `--owner
  <user>` and `--skip-workflows`), "There is no user <x> on this site.", flag summaries.
- Server: "This needs \"Apply changes from another copy of the site\"." (existing words), "It
  carries code, which needs \"Install code on this site\".", "\"<name>\" is not a staged workspace
  of yours: name a new one, or one of yours still staged.", "Workspaces are not turned on for this
  site, so this import cannot be sent for approval.", "It holds conflicts to settle first.",
  "Leave it out: the import goes into a workspace and is sent for approval."
- Back office: the merge-only outcome "<workspace> holds the import. Main is unchanged until it
  is merged." with *Open the workspace*, and a refusal to send shown as a warning tag.

### Differences from the board

- Uui look: `uui-table` for the covered list, `uui-input`/`uui-label` for *Workspace*,
  `uui-checkbox` for *Editable* and *Skip the workflows*, `uui-button`s; *Cancel* is not drawn,
  as the dashboard has no dialog to cancel (its *Check again* and *Download answers* stay).
- *Open the workspace* switches to the workspace (`switchWorkspace`), as the covered prompt does.
- The board's "12 pages · 3 media · 2 forms" line and the items' places (Home › Visit) are not
  shown: the dashboard's existing finding rows name each item and its workflow.

### Not done

- No browser test: nothing in the browser suite puts a bundle on the Changes dashboard to import,
  and adding that fixture was left out; the screen is covered by the dashboard's HTTP tests and
  the words' unit test.
- The negative of decision 4 at the HTTP level (someone with "Apply changes" but not the pages'
  Publish sends a locked import, and is refused once it is editable) is in code, not in a test.

## Out of scope

- Changing what a workflow covers, or an administrator's merge without approval (`672`).
