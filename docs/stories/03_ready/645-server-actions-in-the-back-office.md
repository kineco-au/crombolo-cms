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

Open, to be asked one at a time before building (the proposal's open decisions 2 and 5):

1. **Changing actions in the back office:** allowed with the Code permission, as templates are, or
   read only there, with changes from the repository or a bundle only?
2. **Workspaces hold no actions of their own:** a draft action posted to from a workspace's preview
   would write to the site's real data, send its emails and take its payments. Either actions are
   never copied into a workspace, so they change in Main or from the repository, or a workspace's
   preview always posts to Main's actions.

The screens are new interface, so they go on a design board, approved before building.

## Acceptance criteria

- [ ] Actions have a folder of their own in the components tree, `components/actions/`, with its icon and count, listing each module
      and the actions it exports.
- [ ] An action module opens in the code editor; it is changed there per decision 1, with the Code
      permission, and never while `CROMBOLO_CODE=locked`.
- [ ] A template's editor links each action it uses to its module.
- [ ] Per decision 2, a workspace neither holds nor runs a draft action.
- [ ] A change's check, and its approval, list the actions it adds or changes apart from its
      templates, as endpoints anyone can post to.
- [ ] The screens as the approved design board draws them.
- [ ] Tests: the row and its count, opening and saving, the permission and the lock, the template's
      links, the workspace rule, the change's list; a browser test of the row and the editor.
- [ ] `docs/writing-components.md`, `docs/changes.md`, `docs/workspaces.md` and the release notes.

**No new CLI command:** `crombolo components list` and the change commands report actions with the
rest; the story adds them to their output.
