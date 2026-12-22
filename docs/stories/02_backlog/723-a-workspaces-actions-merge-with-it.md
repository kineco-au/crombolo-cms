# 723 — A workspace's actions merge with it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 722 · **Ships with:** 722, 724, in one release

## Story

As an approver, I want a change to an action shown and merged with the template change it belongs
to, so that I review the form and what it posts to together.

## Context

Stage one of the proposal [`actions-in-workspaces.md`](../../proposals/actions-in-workspaces.md),
accepted 2026-12-22. Today an action a workspace holds is left out of its merge, its diff and the
change it is sent as, and the preview says "components/actions/<file> is not merged: actions are
changed in Main." Only a change staged from another site merges an action (story `645`).

## Decisions

Open, to be asked before building:

1. **Who may merge an action change** (the proposal's open decision 6): anyone who may merge the
   workspace, as its templates (proposed); or only someone with the Code permission.
2. **Publish without approval** (story `703`): an action change may reach Main that way, as a
   template's may (proposed); or a workspace that changes an action always takes an approval.

## Acceptance criteria

- [ ] An action module merges by line, as every other component does, and a conflict is settled in
      the conflict view.
- [ ] A merge leaves alone an action Main changed and the workspace did not, and a test holds it.
- [ ] The merge's preview lists actions first, under Actions, "Anyone can send to these from the
      site.", each New, Changed or Removed: the group story `645` built.
- [ ] The diff, the Inbox's comparison and a change exported from the workspace carry its actions,
      and the site that takes the change lists them the same way.
- [ ] `actionsLeftOut` and its words are gone.
- [ ] Per decision 1, who may merge; per decision 2, what *Publish without approval* does.
- [ ] `crombolo workspace diff` and `merge`, and the change commands, show and carry a workspace's
      actions, and a test holds it.
- [ ] Tests on SQLite and Postgres.
- [ ] `docs/workspaces.md`, `docs/changes.md`, `docs/workflows.md` and the release notes.
