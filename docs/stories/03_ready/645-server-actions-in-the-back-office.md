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

- [ ] Actions have a folder of their own in the components tree, `components/actions/`, with its icon and count, listing each module
      and the actions it exports.
- [ ] An action module opens in the code editor; it is changed there per decision 1, with the Code
      permission, and never while `CROMBOLO_CODE=locked`.
- [ ] A template's editor links each action it uses to its module.
- [ ] In a workspace, actions show greyed in the tree; one opens read only, Save disabled, saying it
      is changed in Main; a workspace holds no copy of an action, and its preview posts to Main's.
- [ ] A change's check, and its approval, list the actions it adds or changes apart from its
      templates, as endpoints anyone can post to.
- [ ] The screens as the approved design board draws them.
- [ ] Tests: the row and its count, opening and saving, the permission and the lock, the template's
      links, the workspace rule, the change's list; a browser test of the row and the editor.
- [ ] `docs/writing-components.md`, `docs/changes.md`, `docs/workspaces.md` and the release notes.

**No new CLI command:** `crombolo components list` and the change commands report actions with the
rest; the story adds them to their output.
