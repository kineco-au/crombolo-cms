# 691 — A covered page is rolled back through a workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** next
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
- **In a workspace, rollback is allowed** and adds to the workspace's changes. The versions offered
  are Main's and the workspace's own saves, newest first, each tagged *Main* or *This workspace*.
  Where Main has changed a field since the chosen version, the two interleave: the field is shown
  under *Changed in Main since this version*, side by side (*This version* / *Main's*), and the
  editor chooses *Use this version's* or *Keep Main's*; *Roll back* is enabled once each is chosen.
  Every other field the version differs in is listed under *Rolled back*. Where Main changes the
  item again after the rollback, the merge shows the conflict, resolved in story `679`'s view.
- **The command line in Main** refuses a covered item's rollback as other covered commands do,
  naming the workflow and `--workspace <name>`; it creates nothing by itself.
- **Library items** a workflow covers roll back the same way.

Decided 2026-12-20 (questions 1–3): the CLI refuses without `--workspace`; both histories, with the
interleaving made explicit (artboard 26, to approve); Library items included. Size L.

## Acceptance criteria

- [ ] Rolling back a covered page in Main is refused (`409`, `operationStatus: "Covered"`) and the
      back office's dialog creates a workspace holding the rollback and switches to it; nothing in
      Main changes until it is approved and merged.
- [ ] Rolling back in a workspace, covered or not, offers Main's versions and the workspace's own
      saves (artboard 26), writes the version into the workspace's copy, Main untouched, and shows
      in the workspace's Changes list; a field Main changed since the version is chosen, *Use this
      version's* or *Keep Main's*, before *Roll back* is enabled.
- [ ] The workspace's saves are listed by a workspace-aware history (server and the fork's history
      and rollback screens); `crombolo content history <page> --workspace <name>` lists both.
- [ ] A rollback in a workspace whose item Main has since changed is a conflict at merge, resolved
      in `679`'s view.
- [ ] The same for a covered Library item.
- [ ] An item no workflow covers, and a site with no workflows, roll back in Main as before.
- [ ] Command line: `crombolo content rollback <page> <version> --workspace <name>` (creating the
      workspace or using one open), `--keep-main <field>…` / `--use-version <field>…` for the
      fields Main changed since, refused while one is not named; the same for Library items; in
      Main, a covered item without `--workspace` is refused as other covered commands are.
- [ ] Tests on both databases; `docs/workflows.md` and `docs/workspaces.md` (rollback leaves "Not
      gated" and "Main's own"); release notes.
- [ ] Main: `669`'s dialog. Workspace: artboard 26, approved before it is built. New words: "This
      workspace", "Changed in Main since this version", "This version", "Use this version's",
      "Rolled back", "Roll back", "Rolled back to <when>".
