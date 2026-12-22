# 722 — A workspace holds its own copy of the site's actions

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L
**Depends on:** 645, 679 · **Ships with:** 723, 724, in one release

## Story

As a developer changing a form and the action it posts to, I want my workspace to hold its own copy
of the site's actions, so that I can change both in one piece of work.

## Context

Stage one of the proposal [`actions-in-workspaces.md`](../../proposals/actions-in-workspaces.md),
accepted 2026-12-22. It reverses decision 2 of story `645`, "never copied into a workspace": today a
workspace takes no copy of `components/actions/`, shows them greyed and read-only, and refuses a
save with "Actions are changed in Main.".

A draft action is trusted code, as a draft template is. It is not run from a workspace's site until
story `724`: until then a form or island in a template on a workspace's site posts to Main's
action, as today. So `722`, `723` and `724` ship in the same release, and none is released alone.

## Decisions

Taken 2026-12-22, each asked on its own.

1. **No sandbox;** a workspace's actions are saved under a template's rules.
2. **An unchanged action follows Main.** It reads as Main has it now, as a workspace's types do
   (story `558`). One the workspace changed keeps its own text, and is marked "Changed in Main" when
   Main moves on. This settles the proposal's open decision 7.
3. **No refusal.** A post from a workspace's site goes to Main's action until `724`, which ships
   with this story.
4. **A change hidden since story `645`** in a workspace opened before it is replaced with Main's at
   the upgrade.
5. **The command line:** only `crombolo components new` gains a workspace for an action, as it has
   for a template. `components list` and `check` take none for a template either, and a
   workspace's actions show in `workspace diff` and `workspace files`.

## Design

The Actions row in a workspace becomes what it is in Main: "An action module, in Main" on the board
"Story 645: server actions in the back office". That board's "The same, in a workspace" no longer
applies. No new board.

## Acceptance criteria

- [x] A workspace takes a copy of `components/actions/` when it is opened, in the same file list as
      its other components, each text kept once by hash.
- [x] An action the workspace has not changed follows Main's: changed, made and removed in Main,
      it is so in the workspace. One the workspace changed keeps its own.
- [x] At the upgrade, every open workspace's actions are Main's: one opened since story `645` is
      given them, and one opened before has its hidden copy, changed or not, replaced. The
      migration names the release it ships in and is undone in every test rewind.
- [x] With the workspace's header, the Actions row lists the workspace's modules, and one is made,
      opened, saved, renamed and deleted there under a template's rules: the Code permission, never
      while code is locked, compiled first, audited, and a generation that fails its checks not
      taken.
- [x] The greyed row, the read-only editor and "Actions are changed in Main." are gone.
- [x] Undo change (`677`), copy to another workspace (`678`), changed in Main and Update from Main
      (`679`), the diff and the conflict view treat an action module as any other file of the
      workspace.
- [x] A workspace's views are written with its own action modules, so a template importing one it
      made or changed compiles and the generation's checks run. A post from its site still runs
      Main's action until `724`.
- [x] A workflow covering *Types and code* covers a workspace's action changes, and a test holds it.
- [x] `crombolo components new actions/<name> --workspace` makes one in the workspace, as for a
      template, and "Actions are changed in Main." goes from it; a test holds it.
- [ ] Tests on SQLite and Postgres, and a browser test of an action changed in a workspace.
- [x] `docs/workspaces.md` ("No actions" goes), `docs/writing-components.md`, `docs/rendering.md`
      and the release notes, with the migration.

## Implementation

- **The copy and following Main.** `snapshot` in `packages/server/src/workspace-schema.ts` no
  longer leaves out `components/actions/`, so a workspace lists Main's modules as it opens, each
  by hash. `follow` (story 558) now follows action modules too (`isFollowedKey`): one whose hash
  is still its base is brought to Main's (the site's list where it is kept, else the
  `components/actions/` folder), one Main made is added, one Main removed goes. Moving actions
  builds no rows, and if Main's types do not build with the workspace's, the actions still move.
  `putBack` (677) puts an action back as Main's.
- **Made, saved, renamed and deleted there.** The workspace's components port no longer holds
  `actions/` as Main's only (`ports.ts`); `workspaceActionFilePort`
  (`adapters/action-file-port.ts`) holds a module's name to an action's and refuses one taken by
  another extension, against the workspace's own list (`actionPathProblemAmong`). The Code
  permission, the code lock, the compile check and the audit are the components' file API's, as
  for a template. `MAIN_ONLY_DETAIL` is gone.
- **The list.** `GET <plugin>/api/actions` with the header runs in the workspace's scope (so it
  follows Main first) and reads the workspace's files (`actionModulesOf`, `actionFoldersOf` in
  `action-modules.ts`; `readActions` in `actions-api.ts`). `readOnlyBecause` is `locked` or null;
  `foldersEditable` is false in a workspace. `actions/folders` answers 409 "Folders are the
  site’s, and are changed in Main." with the header, the words the file API already uses for a
  template's folder.
- **Views.** `workspace-views.ts` writes the workspace's own action modules into its tree in place
  of Main's, so its generation's `loadActions` checks run on them. A post still goes to the node's
  Main registry.
- **Diff, workflows, Changes.** `workspace-checks.ts` `diff` no longer drops `actionsLeftOut`;
  `workspace-requests.ts` coverage counts an action change as *Types and code*; the Changes list
  places one under "Actions" (`filePlace`). The merge plan's `actionsLeftOut`, the preview's note
  and the exported change are left for 723.
- **Back office.** `actions-model.js`: no `workspace` reason, and `actionChoices` takes whether
  folders may be changed. `actions-tree.js`: no greyed row; each module, folder and the Actions
  row carry `crombolo-item-marks` by `/actions/<path>`, and a marked module's menu offers *Copy
  to workspace…* and *Undo change* (`undoChoices`, as the forms tree does). `workspace-marks.ts`
  answers in `below` the folders above any marked file, so the code trees' folders are marked
  too. `actions-client.js` tells the workspace changed after each save, so the marks are read
  again (it does not go through the back office's HTTP client). `action-module.js`: the screen carries
  `crombolo-screen-banner` for `/actions/<path>`, so the "Changed in Main" line and the update
  view show as on any file's screen.
- **Command line.** `crombolo components new actions/<name> --workspace <name>` writes the module
  into the workspace through `writeFileWhere`, as for a template.
- **Migration 153** `GiveWorkspacesMainsActions` (`packages/data/src/schema/workspace-actions.ts`,
  release 0.108.0): in every open workspace without a staged change, the rows of action modules
  go and Main's are listed from `site_file`; where the site keeps no list, `follow` gives them on
  the next request. A staged change's actions are the change's own and are kept. Undone in every
  rewind (`undoWorkspaceActions`, `WORKSPACE_ACTIONS_REWIND`).
- **Tests.** `tests/actions-backoffice.test.ts` ("actions in a workspace (story 722)" and the
  workspace cases of 713's), `tests/workspace-actions-migration.test.ts`,
  `tests/workflow-kinds.test.ts`, and `tests/browser/actions.browser.ts`.
