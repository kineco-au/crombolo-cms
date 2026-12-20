# 691 — A covered page is rolled back through a workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** next
**Depends on:** 669, 679, 684

## Story

As an editor whose page a workflow covers, I want to roll it back to an earlier version, so that
undoing a bad change goes through approval like any other change rather than being impossible.

## Context

Today a covered page cannot be rolled back anywhere: Main refuses it (story `669`'s gate), and a
workspace does not offer it (`docs/workflows.md`, "Not gated" and "Main's own"). Rolling back a
Library item a workflow covers is refused in Main the same way (story `684`). Decided 2026-12-20:

- **In Main, rolling back a covered item opens a new workspace holding the rollback.** The rollback
  is refused as any covered change is, and the back office asks as it does for a Save or Publish
  (story `669`'s *<workflow> covers this page* dialog, its *Workspace* name, *Create workspace*):
  the workspace is created with the chosen version's values as its change to the item, and the
  editor is switched to it, to send for approval. An item no workflow covers rolls back in Main as
  now.
- **In a workspace, rollback is allowed** and adds to the workspace's changes: the item's copy in
  the workspace takes the chosen version's values, replacing what the workspace held for it. The
  versions offered are Main's and the workspace's own saves. Where Main has changed the item since
  the workspace took it, the merge shows the conflict, resolved in story `679`'s view.

## Acceptance criteria

- [ ] Rolling back a covered page in Main is refused (`409`, `operationStatus: "Covered"`) and the
      back office's dialog creates a workspace holding the rollback and switches to it; nothing in
      Main changes until it is approved and merged.
- [ ] Rolling back in a workspace, covered or not, writes the version into the workspace's copy;
      Main is untouched; the change shows in the workspace's Changes list.
- [ ] A rollback in a workspace whose item Main has since changed is a conflict at merge, resolved
      in `679`'s view.
- [ ] The same for a covered Library item.
- [ ] An item no workflow covers, and a site with no workflows, roll back in Main as before.
- [ ] Command line: `crombolo content rollback <page> --version <v> [--workspace <name>]`, and
      the same for Library items; in Main, a covered item answers as other covered changes do,
      with `--workspace <name>` creating or using one.
- [ ] Tests on both databases; `docs/workflows.md` and `docs/workspaces.md` (rollback leaves "Not
      gated" and "Main's own"); release notes.
- [ ] No new screen: `669`'s dialog and Umbraco's rollback dialog, its words unchanged.
