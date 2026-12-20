# 674 — Workflows are set in Settings, in Main

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 663

## Story

As an approver, I want the rules I approve by to be the site's, not a workspace's own copy, so
that no workspace can change the workflow that judges it.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

A workflow is a file in `components/workflows/`, and a workspace can change it like any other file
(story `392`). Once a workspace is what gets approved, that lets a workspace rewrite its own rules.

## Decisions

- **Workflows leave workspaces.** They are edited only in Main and take effect at once. A waiting
  workspace is judged by Main's workflows as they are when each decision is made.
- **They stay files,** so they deploy with the code, travel in bundles and are read only where
  code is locked.
- **A card in Settings, *Workflows*,** replaces the node in the Components tab.
- **Settings to read, Code as well to change.** Types and forms is no longer asked.
- **Without Code** the screen is read only and says "You don't have permissions to edit this
  page". The other kinds' read-only words stay as they are.
- **The group editor** lists workflows under Code: "Content, media and member types, data types
  and forms." and "Templates, components, stylesheets, scripts and workflows."

**Design:** Artboard 22 approved 2026-12-19: *Workflows* as a Settings card; without Code, read only with "You don't have permissions to edit this page", each workflow with its stages and what it covers.

## Acceptance criteria

- [x] A workspace no longer holds workflow files: the workflow routes ignore the workspace header,
      a workflow file in a workspace's files or in a change staged into one is refused, naming
      it, and `workspace-marks` no longer marks workflows.
- [x] A migration, or the upgrade, takes a workflow change out of each open workspace and names
      the workspace in `crombolo upgrade check`, so nothing is dropped silently.
- [x] The Workflows card is in Settings for everyone with Settings; the Components tab's node is
      gone, and old addresses lead to the card.
- [x] Workflows are no longer visible anywhere in the Components tab: no node, and none of
      `components/workflows/` in its files, search or a workspace's list of changes there.
- [x] Saving needs Settings and Code, code not locked and the site writable; the read-only words
      are as above.
- [x] The findings a workflow change raised at a merge (`workflow-requests-withdrawn`) are raised
      as it is saved in Main, and a workflow's `onChange` applies to workspace requests.
- [x] The group editor's two lines read as above, and `docs/permissions.md` agrees.
- [x] `crombolo workflows new|edit|delete` refuse `--workspace`, saying where workflows are set.
- [x] Tests on both databases: the refusals; the permission; a workflow change in Main reaching a
      waiting workspace; a browser test of the card.
- [x] `docs/workflows.md`, `docs/workspaces.md`, `docs/backoffice-hosting.md`; release notes, with
      the upgrade note.

## Implementation notes

- **Main only, as member types (540) and actions (645) are.** `isWorkflowKey` and
  `isMainOnlyKey` (`definition-tree.ts`): a workspace copies no workflow, Main's are laid into
  its definitions (`withMainOnly`), its merge plan, marks, diff, list of files, review and export
  leave them out, and its file routes refuse a write under `components/workflows/`
  (`mainOnly` in `workspace-file-port.ts`) with `"<path>" is a workflow, and workflows are set
  in Main, in Settings.` Main's own component routes hide the folder and refuse writes there
  (`withoutFolder`), so nothing of it shows in the Components tab's tree or search.
- **The workflow routes ignore the workspace header** (`server.ts`, `approvals-api.ts`): a save
  writes Main's file and syncs at once. A save in Main is not recorded as a person's change, since
  no change carries a workflow.
- **Changes:** a change carrying a workflow file is refused when read
  (`changeFileProblem`, `WORKFLOW_PLACE`), and one staged into a workspace is refused naming each
  file (`change-transfer.ts`). A site staged as a change (680) leaves its workflows out and names
  them (`workflows` in the answer, and `crombolo changes stage`), rather than refusing the site.
- **Migration 145 `TakeWorkflowsOutOfWorkspaces`** (`workflows-in-main.ts`, 0.106.0) deletes the
  workflow rows of every open workspace; `crombolo upgrade check` lists each workspace with a
  workflow change first (`workflowChangesInWorkspaces`).
- **`onChange` reaches workspace requests** (`syncWorkflows`, `ApprovalRepository.waitingPartsUnder`):
  `restart` starts the part again under the new stages; `withdraw`, or the workflow removed,
  withdraws every part and finishes the request `withdrawn`, saying `Withdrawn: the workflow
  "<name>" changed.` or `… was removed.` The designer's preview lists waiting workspaces beside
  pages. Deleting one with requests waiting is refused (409) with the
  `workflow-requests-withdrawn` finding until its body accepts it; the card's delete confirmation
  accepts it.
- **Permissions:** reading needs Settings, changing Settings and Code (`mayChangeWorkflows`,
  `CHANGE_NEEDS.workflow`), locked code and an unwritable site as before. The CLI's workflow
  commands are in the Settings section; a change refuses without Code, and `--workspace`
  (hidden) only refuses.
- **The card:** `Crombolo.Dashboard.Workflows` in Settings (`dashboard/workflows`), in the
  Site group after Webhooks; `section/content/structure/workflows`, `section/settings/workflows`
  and the Forms section's old address lead to it. The designer's folder routes went with the
  Components node: new workflows are made at the root of `components/workflows/`.

### Decisions taken (maintainer away)

- A workspace request's part withdrawn by `onChange` withdraws the whole request, as a send-back
  of one workflow sends all of it back (664).
- The upgrade deletes every workflow row of an open workspace, changed or not; only changed ones
  are named by `upgrade check`.
- A site bundle staged as a change leaves workflows out and names them; any other change carrying
  one is refused.
- Folders of workflows are no longer managed on the card; files in sub-folders still load.
- A workflow added in Main is not added to a request already waiting; it covers the next one.

### Words beyond the approved ones

- Card description: "Who approves changes, stage by stage"; button "Create workflow".
- Refusals: `"<path>" is a workflow, and workflows are set in Main, in Settings.`;
  `"<change>": its file "<path>" is a workflow, and workflows are set in Main, in Settings.`;
  `Workflows are set in Main, so these were left out: <names>.`
- CLI: "Workflows are set in Main, in Settings, never in a workspace: nothing was changed." (hint
  "Leave out --workspace."); "Changing a workflow needs the Code section as well as Settings,
  which your groups don't give you."; `upgrade check`: `workflows  the workspace "<name>"
  changes <files>: the upgrade takes its changes out, since workflows are set in Main`.
- Request outcome: `Withdrawn: the workflow "<name>" changed.` / `… was removed.`
- API read refusal: "You do not have access to set up workflows."

### Differences from the board

- The card lists workflows in the designer's Umbraco table (name, what it covers, stages, View or
  Edit) rather than rows of "N stages · covers"; the list's box has no heading of its own under
  the card's title.

### Tests

- `tests/workflows-in-main.test.ts` (refusals, marks and diff, migration and upgrade check,
  permissions, CLI), `tests/workspace-requests.test.ts` (restart, withdraw, delete reaching a
  waiting workspace), `tests/workspace-designers.test.ts`, `tests/staged-definitions-refused.test.ts`,
  `tests/definitions-as-code.test.ts`, `tests/dashboard.test.ts`, `tests/content-strip.test.ts`.
- Browser: `tests/browser/workflow-section.browser.ts` (the card, old addresses, read only
  without Code), written and not run; Postgres runs in CI.
