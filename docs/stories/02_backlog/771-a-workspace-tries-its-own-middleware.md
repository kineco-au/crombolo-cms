# 771 — A workspace tries its own middleware

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.110.0
**Depends on:** 769, 770 · **Ships with:** 767–773, in one release

## Story

As a developer adding middleware, I want my workspace's site to run its own, so that I can see what
it does to every page before the live site runs it.

## Context

From the proposal [`routes-in-components.md`](../../proposals/routes-in-components.md), accepted
2026-12-23. Story `770` keeps a site's middleware in `components/middleware/`, run where the config
lists `componentMiddleware()`. That entry asks, for each request, whose files to run, so a
workspace's site can run the workspace's with no chain built ahead for it.

A mistake in middleware can break every page, so a workspace is where one is safest tried.

## Decisions

Taken 2026-12-23.

1. **A workspace's site runs the workspace's middleware,** in the place the config gives the entry.
   The config is Main's: a workspace changes the files, never where the entry is listed.
2. **Main's preview runs Main's,** and a workspace's preview the workspace's, as their templates are.
3. **What is turned off is off everywhere** (story `770`): a workspace cannot turn one back on for
   itself.
4. **Middleware follows the site's rule for code** at a merge, as a route does (story `769`).

## Design

The merge view's Middleware list is on the board "Routes and middleware in Components" (story
`767`), approved before the build.

## Acceptance criteria

- [ ] A workspace takes a copy of `components/middleware/` when it is opened. A module it has not
      changed follows Main's; one it changed keeps its own and is marked "Changed in Main".
- [ ] With the workspace chosen, the Middleware row lists the workspace's, in the order they would
      run, and one is made, opened, saved, renamed, deleted and moved up and down there.
      `crombolo components new middleware/<name> --stage <stage> --workspace <name>` writes one into it.
- [ ] A request to a workspace's site, and to its preview, runs the workspace's middleware: one it
      added runs there and not on the live site, one it changed runs as changed, one it removed does
      not run there, and a changed `order` is the order there.
- [ ] One that throws on a workspace's site answers the error page there, and the live site is
      untouched.
- [ ] One turned off is not run on a workspace's site either, and the workspace's list says it is off.
- [ ] The merge view and `crombolo workspace merge --dry-run` list middleware first, with routes, in
      words: one added, with its stage and "Runs on every page" where it has no matcher or one that
      matches every page; one taken away; one whose matcher or stage changed; the order changed.
- [ ] A merge is refused, with nothing written and the file named, where Main's middleware would not
      load after it.
- [ ] Merging a workspace that changed one needs the Code permission, and is sent for approval where
      a workflow covers *Types and code*. After the merge the live site runs it with no restart.
- [ ] Undo change, copy to another workspace, changed in Main, Update from Main, the diff and the
      conflict view treat a middleware module as any other file of the workspace.
- [ ] `docs/workspaces.md`, `docs/rendering.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
