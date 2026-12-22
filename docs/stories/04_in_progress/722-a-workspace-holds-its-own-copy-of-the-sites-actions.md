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

- [ ] A workspace takes a copy of `components/actions/` when it is opened, in the same file list as
      its other components, each text kept once by hash.
- [ ] An action the workspace has not changed follows Main's: changed, made and removed in Main,
      it is so in the workspace. One the workspace changed keeps its own.
- [ ] At the upgrade, every open workspace's actions are Main's: one opened since story `645` is
      given them, and one opened before has its hidden copy, changed or not, replaced. The
      migration names the release it ships in and is undone in every test rewind.
- [ ] With the workspace's header, the Actions row lists the workspace's modules, and one is made,
      opened, saved, renamed and deleted there under a template's rules: the Code permission, never
      while code is locked, compiled first, audited, and a generation that fails its checks not
      taken.
- [ ] The greyed row, the read-only editor and "Actions are changed in Main." are gone.
- [ ] Undo change (`677`), copy to another workspace (`678`), changed in Main and Update from Main
      (`679`), the diff and the conflict view treat an action module as any other file of the
      workspace.
- [ ] A workspace's views are written with its own action modules, so a template importing one it
      made or changed compiles and the generation's checks run. A post from its site still runs
      Main's action until `724`.
- [ ] A workflow covering *Types and code* covers a workspace's action changes, and a test holds it.
- [ ] `crombolo components new actions/<name> --workspace` makes one in the workspace, as for a
      template, and "Actions are changed in Main." goes from it; a test holds it.
- [ ] Tests on SQLite and Postgres, and a browser test of an action changed in a workspace.
- [ ] `docs/workspaces.md` ("No actions" goes), `docs/writing-components.md`, `docs/rendering.md`
      and the release notes, with the migration.
