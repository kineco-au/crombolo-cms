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
  Rollback is all or nothing (revised 2026-12-20): picking a version shows what rolls back, each
  field's value now struck through beside the version's, a field Main changed since that version
  tagged *Changed in Main since*; *Roll back* restores the whole version. The rollback is a new
  version, the workspace's newest save, "rolled back to <when>": nothing after the chosen version
  is removed, so a rollback can itself be rolled back. No choice per field for
  now. Where Main changes the
  item again after the rollback, the merge shows the conflict, resolved in story `679`'s view.
- **The command line in Main** refuses a covered item's rollback as other covered commands do,
  naming the workflow and `--workspace <name>`; it creates nothing by itself.
- **Library items** a workflow covers roll back the same way.

Decided 2026-12-20 (questions 1–3): the CLI refuses without `--workspace`; both histories, rolled back whole, a field Main
changed since tagged (artboard 26, approved 2026-12-20); Library items included. Size L.

## Acceptance criteria

- [x] Rolling back a covered page in Main is refused (`409`, `operationStatus: "Covered"`) and the
      back office's dialog creates a workspace holding the rollback and switches to it; nothing in
      Main changes until it is approved and merged.
- [x] Rolling back in a workspace, covered or not, offers Main's versions and the workspace's own
      saves (artboard 26), shows what rolls back with fields Main changed since tagged, writes the
      whole version into the workspace's copy as a new version (listed first, "rolled back to
      <when>"; no version removed), Main untouched, and shows in the workspace's
      Changes list.
- [x] The workspace's saves are listed by a workspace-aware history (server and the fork's history
      and rollback screens); `crombolo content history <page> --workspace <name>` lists both.
- [x] A rollback in a workspace whose item Main has since changed is a conflict at merge, resolved
      in `679`'s view.
- [x] The same for a covered Library item.
- [x] An item no workflow covers, and a site with no workflows, roll back in Main as before.
- [x] Command line: `crombolo content rollback <page> <version> --workspace <name>` (creating the
      workspace or using one open), its `--culture`, `--property` and `--dry-run` as in Main; the same for Library items; in
      Main, a covered item without `--workspace` is refused as other covered commands are.
- [x] Tests on both databases; `docs/workflows.md` and `docs/workspaces.md` (rollback leaves "Not
      gated" and "Main's own"); release notes.
- [x] Main: `669`'s dialog. Workspace: artboard 26, approved 2026-12-20. New words: "This
      workspace", "Changed in Main since", "Rolls back", "Roll back", "Rolled back to <when>".

## Implementation notes

- **Storage.** Migration 148 (`AddRolledBackTo`, release 0.106.0) adds
  `content_version.rolled_back_to`, the date of the version a rollback brought back; a rollback
  sets it in Main and in a workspace, so the list says *rolled back to <when>*. Undone in every
  test rewind (`undoRolledBackTo`, `ROLLED_BACK_TO_REWIND`).
- **Repository** (`DocumentRepository`, pages and Library items alike): the workspace refusal
  of `rollback` is gone. In a workspace a version is read as the workspace saw it
  (`#rowsAtVersion`: its own event over its base, a Main one as Main had it), compared with the
  workspace's copy now, and the rollback is written by `#rollbackInWorkspace` as a workspace
  event of kind `rollback`, its values appended over the copy, the workspace document marked
  edited: a change like a save, in the Changes list and a 679 conflict where Main changes the
  item afterwards. `versionsHere` lists Main's versions and the workspace's own (`workspace:
  true`), newest first, the workspace's newest its draft; `history()` uses it.
  `changedInMainSince(version)` names each field (and the name) Main changed after that version.
  Another workspace's versions are neither listed nor read (404).
- **Operations.** A page rollback now records who made it (it recorded none before).
- **HTTP.** `PostDocumentVersionByIdRollback` and `PostElementVersionByIdRollback` move from
  `WORKSPACE_REFUSALS` to `WORKSPACE_OPERATIONS`, so the covered prompt's replay of a refused
  Main rollback lands in the new workspace. The History routes take the `Crombolo-Workspace`
  header (refusing workspaces off, an unknown or merged workspace, and a write to one sent or
  staged), tag each version `where: main|workspace`, carry `rolledBackTo`, and add
  `GET …/content/versions/{id}/rolls-back`: `{ key, version, rows: [{ property, name, culture,
  now, atVersion, changedInMain }] }`, Main's changes since first.
- **Back office.** In Main nothing new: Umbraco's rollback modal posts the rollback, Main
  refuses it, and 669's covered prompt opens a workspace holding it and switches to it. In a
  workspace, a crombolo *Rollback* entity action for documents and elements
  (`workspace-rollback.js`, `workspace-rollback-model.js`) opens a dialog drawn from artboard 26
  with uui; `Crombolo.Condition.InWorkspace` (`workspace-rollback-condition.js`) shows it only in
  a workspace and is appended (`extensionRegistry.appendCondition`) to Umbraco's two rollback
  actions with `match: false`, so each shows where it belongs. The History tab sends the
  workspace header and tags each version *Main* / *This workspace*.
- **Command line.** `content rollback … --workspace <name>` (opened if there is none, through
  `workspaceForPages`) and `content history … --workspace <name>`, for pages and `library:/…`
  items; Main's covered refusal says `--workspace <name>` through `refusalWords`. A hosted
  profile with `--workspace` is refused: the hosted site has its own.
- **Tests:** `tests/workspace-rollback.test.ts` (HTTP: Main refusal with the prompt's `covered`
  body, the replay in a workspace, both histories, what rolls back with Main's changes since,
  the rollback as a new version rolled back in turn, another workspace's versions refused, the
  merge conflict, a Library item, an uncovered page in Main), `tests/workspace-rollback-model.test.ts`
  (the dialog's rows and the History tab's tags), `tests/covered-cli.test.ts` and
  `tests/kinds-in-main.test.ts` (the commands, page and Library item),
  `tests/browser/workspace-rollback.browser.ts` (written, not run). Run locally on SQLite; the
  Postgres run is CI's.

### Decisions taken (maintainer away)

- **No fork change.** Criterion 3 named "the fork's history and rollback screens"; rather than
  change Umbraco's rollback modal in `vendor/umbraco-client`, the plugin hides Umbraco's
  rollback action in a workspace (an appended condition, a permitted registry call) and offers
  its own there, drawn from artboard 26. Main keeps Umbraco's modal, whose refusal the covered
  prompt already turns into a workspace.
- **The draft is listed, not pickable,** in the workspace's dialog: rolling back to it changes
  nothing.
- **`rolled_back_to` is a column,** not derived, so the list can say what a rollback went back
  to after later versions; Main rollbacks set it too.
- **The CLI keeps `--property` and `--culture`** in a workspace, as the story's criteria ask;
  the back office rolls back whole.
- **A workspace version older than an *Update from Main*** is read over the current base (listed
  in `docs/workspaces.md`, Known gaps).
- 669 decision 3 and 684 decision 4 (rollback refused in a workspace) are superseded.

### Words beyond the approved ones

- The dialog's list is labelled *Versions* (for screen readers, as the board's section) and its
  close button is *Cancel*.
- CLI: `content history` marks *This workspace* / *Main* and *rolled back to <when>*; a hosted
  profile with `--workspace`: "--workspace is for this site; a hosted site has its own."; the
  rollback's and history's help gain one paragraph and one example each.
