# 684 — Main refuses a change of a kind a workflow covers

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 669, 673

## Story

As someone relying on a workflow that covers media, the library, types and code or settings, I want
a change to them made in Main to be refused as a covered page's is, so that the workflow cannot be
gone around.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md),
decision 5: a covered change cannot be saved or published onto Main. Story `669` built that refusal
for pages, at one place in the content operations gate. Story `673` let a workflow cover kinds and
made a workspace changing one need that workflow's approval, but left Main ungated by kind
(673's decision 5): media or a type changed directly in Main is not stopped.

## Acceptance criteria

- [ ] A write to Main of a media item, library item, file of *Types and code* or *Settings* value
      that a workflow covers is refused at one place per area, naming the workflow, for every path
      (management API, plugin routes, remote protocol, API clients, command line), administrators
      included, by the same `workflowKindOfFile` mapping 673 uses.
- [ ] The back office offers 669's prompt for these too (artboard 10's words), saving the change
      into a new workspace and switching to it.
- [ ] Bundles and imports leave covered kinds out and list them, as 669 does pages; `--skip-workflows`
      writes them.
- [ ] `--workspace <name>` on each command that changes them.
- [ ] A test walks every write route of these areas and fails if one writes a covered kind to Main.
- [ ] Tests on both databases; `docs/workflows.md`; release notes.
