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

- [ ] A workspace no longer holds workflow files: the workflow routes ignore the workspace header,
      a workflow file in a workspace's files or in a change staged into one is refused, naming
      it, and `workspace-marks` no longer marks workflows.
- [ ] A migration, or the upgrade, takes a workflow change out of each open workspace and names
      the workspace in `crombolo upgrade check`, so nothing is dropped silently.
- [ ] The Workflows card is in Settings for everyone with Settings; the Components tab's node is
      gone, and old addresses lead to the card.
- [ ] Workflows are no longer visible anywhere in the Components tab: no node, and none of
      `components/workflows/` in its files, search or a workspace's list of changes there.
- [ ] Saving needs Settings and Code, code not locked and the site writable; the read-only words
      are as above.
- [ ] The findings a workflow change raised at a merge (`workflow-requests-withdrawn`) are raised
      as it is saved in Main, and a workflow's `onChange` applies to workspace requests.
- [ ] The group editor's two lines read as above, and `docs/permissions.md` agrees.
- [ ] `crombolo workflows new|edit|delete` refuse `--workspace`, saying where workflows are set.
- [ ] Tests on both databases: the refusals; the permission; a workflow change in Main reaching a
      waiting workspace; a browser test of the card.
- [ ] `docs/workflows.md`, `docs/workspaces.md`, `docs/backoffice-hosting.md`; release notes, with
      the upgrade note.
