# 722 — A workspace holds its own copy of the site's actions

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L
**Depends on:** 645, 679

## Story

As a developer changing a form and the action it posts to, I want my workspace to hold its own copy
of the site's actions, so that I can change both in one piece of work.

## Context

Stage one of the proposal [`actions-in-workspaces.md`](../../proposals/actions-in-workspaces.md),
accepted 2026-12-22. It reverses decision 2 of story `645`, "never copied into a workspace": today a
workspace takes no copy of `components/actions/`, shows them greyed and read-only, and refuses a
save with "Actions are changed in Main.".

A draft action is trusted code, as a draft template is. It is not run from a workspace's site until
story `724`; until then a post to an action the workspace changed is refused there.

## Decisions

Decided (maintainer, 2026-12-22): no sandbox; a workspace's actions are saved under a template's
rules.

Open, to be asked before building:

1. **A copy or an overlay** (the proposal's open decision 7): the workspace's actions frozen at open,
   as its other components are (proposed); or only the modules it changed, over Main's current ones.
2. **The refusal's words:** "This runs once the workspace is merged." (proposed).

## Design

The Actions row in a workspace becomes what it is in Main: "An action module, in Main" on the board
"Story 645: server actions in the back office". That board's "The same, in a workspace" no longer
applies. No new board.

## Acceptance criteria

- [ ] A workspace takes a copy of `components/actions/` when it is opened, in the same file list as
      its other components, each text kept once by hash.
- [ ] At the upgrade, a workspace opened since story `645` is given Main's actions as they are; one
      opened before has its hidden copy replaced with Main's. The migration names the release it
      ships in and is undone in every test rewind.
- [ ] With the workspace's header, the Actions row lists the workspace's modules, and one is made,
      opened, saved, renamed and deleted there under a template's rules: the Code permission, never
      while code is locked, compiled first, audited, and a generation that fails its checks not
      taken.
- [ ] The greyed row, the read-only editor and "Actions are changed in Main." are gone.
- [ ] Undo change (`677`), copy to another workspace (`678`), changed in Main and Update from Main
      (`679`), the diff and the conflict view treat an action module as any other file of the
      workspace.
- [ ] On the workspace's site, a post to an action the workspace changed is refused, per decision 2;
      one it did not change runs as today.
- [ ] `crombolo components new`, `list` and `check` take `--workspace` for an action as for a
      template, and a test holds it.
- [ ] Tests on SQLite and Postgres, and a browser test of an action changed in a workspace.
- [ ] `docs/workspaces.md` ("No actions" goes), `docs/writing-components.md`, `docs/rendering.md`
      and the release notes, with the migration.
