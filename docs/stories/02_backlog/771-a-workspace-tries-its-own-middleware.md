# 771 — A workspace tries its own middleware

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.110.0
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
3. **What is turned off on the live site is off in a workspace, until the workspace turns it on for
   itself** (asked, 2026-12-23), so that a fix can be tried before visitors get it. It then runs on
   that workspace's site and preview alone. A merge does not carry the switch: the live site's stays
   off until someone turns it on there. Off everywhere, as this story first said, was offered and not
   chosen. A workspace cannot turn off one that is on.
4. **Middleware follows the site's rule for code** at a merge, as a route does (story `769`).
5. **It runs in the workspace's own process,** where its templates and actions do, with `next()`
   answered by the server. Starting that process is not counted in the chain's time limit.
6. **One that cannot be loaded is never passed over:** the workspace goes on with its last good set, and
   with none its site answers the error page, as one may guard a page.

## Design

The merge view's Middleware list is on the board "Routes and middleware in Components" (story
`767`), approved 2026-12-23.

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
- [ ] One turned off on the live site is not run on a workspace's site either, and the workspace's list
      says it is off. Turned on in the workspace, from the list or with
      `crombolo components middleware enable <name> --workspace <name>`, it runs on that workspace's
      site and preview and nowhere else, is audited on the workspace, and `disable` with `--workspace`
      follows the live site's switch again.
- [ ] The merge view and `--dry-run` say of one that is off on the live site that it stays off after the
      merge, and it does.
- [ ] A workspace whose middleware fails its checks runs its last good set; with none, its site answers
      the error page naming the file, and no page is served without them.
- [ ] Its process stopping during a request answers the error page there, and the live site is untouched.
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
