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

Taken 2026-12-22:

1. **Who may merge** is the existing rule: a merge asks each file for what changing it directly
   asks (`docs/permissions.md`), and an action file is code. So merging one needs the Code
   permission, as a template's does.
2. **Approval: as a template.** An action change needs an approval only where a workflow covers
   *Types and code*. Otherwise it rides along with whatever the workspace holds, listed first in
   the merge's preview.
3. **Save without approval** (story `672`): an administrator's bypass with a reason carries an
   action change as it carries a template's.
4. **A merge that would leave Main's actions unable to load is refused,** naming the file: a
   module that does not compile, an export that is not a function, two modules on one id, or a
   template in Main importing an action the workspace removed.
5. **No new words and no new board:** the preview's group is story `645`'s approved "A change
   lists its actions first".

## Acceptance criteria

- [ ] An action module merges by line, as every other component does, and a conflict is settled in
      the conflict view.
- [ ] A merge leaves alone an action Main changed and the workspace did not, and a test holds it.
- [ ] The merge's preview lists actions first, under Actions, "Anyone can send to these from the
      site.", each New, Changed or Removed: the group story `645` built.
- [ ] The diff, the Inbox's comparison and a change exported from the workspace carry its actions,
      and the site that takes the change lists them the same way.
- [ ] `actionsLeftOut` and its words are gone.
- [ ] Merging one needs the Code permission, and a refusal names it.
- [ ] A workflow covering *Types and code* stops a workspace holding only an action change and
      sends it for approval; one covering only pages lets it ride along; *Save without approval*
      carries it. A test holds each.
- [ ] Per decision 4, a merge that would leave Main's actions unable to load is refused, each
      case named and tested, and nothing is written.
- [ ] `crombolo workspace diff` and `merge`, and the change commands, show and carry a workspace's
      actions, and a test holds it.
- [ ] Tests on SQLite and Postgres.
- [ ] `docs/workspaces.md`, `docs/changes.md`, `docs/workflows.md` and the release notes.
