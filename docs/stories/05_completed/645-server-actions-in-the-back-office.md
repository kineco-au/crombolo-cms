# 645 — Server actions in the back office

**Epic:** U — The Components tab · **Priority:** should · **Size:** M · **Release:** 1.0
**Depends on:** 644

## Story

As someone working on a site in the back office, I want to see its server actions beside the templates
that use them, so that a form's `action` leads somewhere I can read, and changing one is held to the
same rules as changing a template.

## Context

From the proposal [`actions-in-components.md`](../../proposals/actions-in-components.md). Templates,
shared components, stylesheets and scripts are listed under Components; actions are not, so someone
reading `<form action={profile.save}>` has nowhere to find what `save` does. An action is a public
endpoint, which a template is not: anyone may post to it, so changing one, and approving a change that
carries one, should say so.

## Decisions

Taken 2026-12-18, each asked on its own.

1. **Changed in the back office with the Code permission,** as templates are, never while
   `CROMBOLO_CODE=locked`. A change made there is in the audit log, and a change set that adds or
   changes an action lists it, for whoever approves, as an endpoint anyone can post to.
2. **Never copied into a workspace.** Actions change in Main or from the repository. In a workspace
   they still show in the components tree, greyed; opening one shows its code in the editor with
   Save disabled and a message that it is changed in Main. A workspace's preview posts to Main's
   actions, so no draft server code runs.

3. **The design board:** https://claude.ai/artifact/RpLqH6Hy5e7nebncCjUi3Q, approved 2026-12-18, with the approval screen's line "Anyone can send to these from the site."

## Acceptance criteria

- [x] Actions have a folder of their own in the components tree, `components/actions/`, with its icon and count, listing each module
      and the actions it exports.
- [x] An action module opens in the code editor; it is changed there per decision 1, with the Code
      permission, and never while `CROMBOLO_CODE=locked`.
- [x] A template's editor links each action it uses to its module.
- [x] In a workspace, actions show greyed in the tree; one opens read only, Save disabled, saying it
      is changed in Main; a workspace holds no copy of an action, and its preview posts to Main's.
- [x] A change's check, and its approval, list the actions it adds or changes apart from its
      templates, as endpoints anyone can post to.
- [x] The screens as the approved design board draws them.
- [x] Tests: the row and its count, opening and saving, the permission and the lock, the template's
      links, the workspace rule, the change's list; a browser test of the row and the editor.
- [x] `docs/writing-components.md`, `docs/changes.md`, `docs/workspaces.md` and the release notes.

**No new CLI command:** `crombolo components list` and the change commands report actions with the
rest; the story adds them to their output.

## Where it is

- **The list.** `GET <plugin>/api/actions` (`packages/server/src/actions-api.ts`) answers the
  modules under `components/actions/`, their folders, each module's actions and, for each action,
  the templates and components that use it, read from their imports (`action-modules.ts`:
  `actionModules`, `actionNames`, `actionUses`). A template is named by its type, a shared component
  by its file. It needs Code (`components`); it answers `readOnlyBecause` `locked` while code is
  locked and `workspace` with a workspace's header. `?module=<path>` answers one module's text,
  always Main's.
- **The tree and the screen.** `Crombolo.MenuItem.Actions` (`actions-tree.js`, weight 440, below
  Workflows, Code permission) is the Actions row with its count of modules, folders first. A module
  opens at `structure/actions?module=<path>` (`action-module.js`): its name, an "N actions" tag,
  the code editor and an Actions aside with "Used by" links. Save goes through the components'
  file API (`partial-view`), so it is Code-checked, audited as `PartialView`, refused while code is
  locked, compiled first and recorded as a change. `actions-model.js` holds the pure parts.
- **A template's links.** A type's Template tab (`type-template-view.js`) reads the template's
  imports of `actions/` and shows "Actions it uses", each linked to its module; the same words are
  links in the code (a Monaco link provider in `type-file-editor.js`, Ctrl/Cmd-click).
- **Workspaces.** A workspace opened from now on takes no copy of `components/actions/`
  (`workspace-schema.ts` `snapshot`). Its components port (`createWorkspaceFilePort`, `mainOnly`)
  hides `actions/` from its tree and refuses a create, save, rename or delete there with
  "Actions are changed in Main."; the file API now passes a refusal's own detail. Its view tree
  (`workspace-views.ts`) writes Main's current action modules over whatever it holds, so its forms
  name and post to Main's. In a workspace the row is greyed and the screen read-only, Save disabled,
  with the message and a lock.
- **Changes.** `changedActions` lists the action modules a change adds, changes or removes, with
  their actions' ids: in a workspace's diff (`actions`), `PUT changes?check=true`, staging from
  another site, and a change's detail in the changes API. The merge and apply view shows them first
  under **Actions**, "Anyone can send to these from the site.", each action with New, Changed or
  Removed, and leaves them out of its other files.
- **Command line.** `crombolo components list` names each action module `kind: action` with its
  `actions`; `changes stage` and `workspace diff` print and return `actions`.
- **Tests.** `tests/actions-backoffice.test.ts` (15), `tests/browser/actions.browser.ts` (2); the
  sweep's Components screen covers `Crombolo.MenuItem.Actions` and an Action module screen is added.
  The browser site gains `components/actions/notes.ts`.

### Decisions made while building

- The board draws the approval screen with Decline and Approve. The place a change is looked at
  before it is applied is the staged change's merge view, whose buttons stay Reject and Apply; the
  Actions group is added there, as drawn, above the rest.
- The count on the Actions row is the number of modules, as the board's 3 for three modules.
- Making, renaming or deleting a module is not on the row: the board draws none, and the story
  asks for listing, opening and saving. A new module comes with the site's code.
- Existing workspaces that copied actions before this keep their rows; they are hidden and refused
  as above, and Main's are rendered over them.
- **A merge leaves a workspace's own action changes out** rather than refusing the merge: a
  workspace opened before this could have changed one, and nothing lets its owner take one file's
  change back, so a refusal would strand the rest of its work. `schema.plan` drops them
  (`actionsLeftOut`) for a workspace holding no staged change, so the merge writes none, the diff
  and the change it is exported as carry none, and the preview notes each by name under To know.
  A change staged from another site still merges its actions: they are the change's, listed for
  whoever applies it.
