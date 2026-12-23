# 769 — A workspace holds and answers its own routes

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.110.0
**Depends on:** 767 · **Ships with:** 767–773, in one release

## Story

As a developer changing a route and the page or island that calls it, I want my workspace to hold
its own copy of the site's routes and answer from them, so that I can try both together and merge
them as one.

## Context

From the proposal [`routes-in-components.md`](../../proposals/routes-in-components.md), accepted
2026-12-23. A workspace holds its own copy of the site's actions, and its site posts to them
(stories `722`–`724`). A route is not copied: a workspace's site answers Main's routes, and a route
there writes to Main (`docs/workspaces.md`).

A route has an address of its own choosing, so a request finds its workspace by the site it was
made to, with no signed field as an action's form has.

## Decisions

Taken 2026-12-23. Those asked on their own are marked.

1. **A workspace's site answers from its own routes,** and never falls back to Main's for a path it
   removed or changed.
2. **What a route writes there follows an action's** (story `724`): a page written through
   `site().content` is one of the workspace's changes, and the rest is real unless wrapped in
   `interceptable`. This reverses "a route on a workspace's host writes to Main".
3. **A route taken away is listed, with where it is named, and can be forced** (asked). A merge, or
   a delete, that takes away an address says "Nothing will answer `<path>`" and names each file of
   the site that contains the address. It stops there until it is told to go on: the question's
   answer in the back office, `--accept-lossy` on the command line. It is a text search, and the
   words say "may still call it".
4. **A protection turned off is said at the merge** in the same words as at a save (story `767`).
5. **Routes follow the site's rule for code:** the Code permission to merge one, sent for approval
   where a workflow covers *Types and code*, and never saved into Main where Main takes changes only
   by a merge.
6. **It runs in the workspace's own process,** as its actions do, and **its answer is passed on as it
   arrives** (asked, 2026-12-23), so that live updates and large downloads behave as they will on the
   live site. Waiting for the whole answer was offered and not chosen. Story `771` passes pages the
   same way.
7. **An extension's and a bundle's routes are Main's there,** as they are not the workspace's to change.
8. **An address is looked for by its fixed part:** `/api/records/` for `/api/records/:species`.

## Design

The merge view gains a Routes list above Actions. It is on the board "Routes and middleware in
Components" (story `767`), approved 2026-12-23.

## Acceptance criteria

- [ ] A workspace takes a copy of `components/routes/` when it is opened. A module it has not changed
      follows Main's; one it changed keeps its own and is marked "Changed in Main" when Main moves on.
- [ ] With the workspace chosen, the Routes row lists the workspace's routes, and one is made,
      opened, saved, renamed and deleted there under an action's rules.
      `crombolo components new routes/<name> --workspace <name>` writes one into it.
- [ ] A request to a workspace's site, and to its preview, is answered by the workspace's routes: one
      it added answers there and not on the live site, one it changed answers as changed, and one it
      removed answers 404 there while the live site still answers it.
- [ ] A request's body reaches the route whatever its type, and its answer is passed on as the route
      sends it, no faster than the visitor reads it. A visitor who leaves aborts the route's `signal`.
- [ ] A workspace that cannot answer, its process stopped, over its time or its routes not loaded,
      answers 503 naming it, never with Main's answer. A process that stops partway through an answer
      ends that answer, and the live site is untouched.
- [ ] Who may call one there is whoever the workspace's site lets in, and each `POST`, `PUT`, `PATCH`
      and `DELETE` is audited on the workspace, as a post to an action is. A read is not.
- [ ] A page made, changed, published or deleted through `site().content` in a route on a workspace's
      site is one of the workspace's changes, and Main is untouched. A workspace waiting for
      approval, or holding a staged change, refuses the write.
- [ ] The merge view and `crombolo workspace merge --dry-run` list routes first, in words: an address
      added, one taken away, one whose methods or callers changed, one with a protection turned off.
- [ ] A merge that takes an address away names each of the site's files containing it, and does not
      go on until told to: the back office asks, and `crombolo workspace merge --yes` refuses
      without `--accept-lossy route-removed`, exiting as blocked and naming the files. Deleting a
      route in the back office asks the same.
- [ ] A merge is refused, with nothing written and the route named, where Main's routes would not
      load after it, or would clash with another's, a bundle's or an extension's.
- [ ] Merging a workspace that changed a route needs the Code permission. Where a workflow covers
      *Types and code* it is sent for approval and its last approval merges it.
- [ ] After the merge the live site answers the new routes with no restart.
- [ ] Undo change, copy to another workspace, changed in Main, Update from Main, the diff and the
      conflict view treat a route module as any other file of the workspace.
- [ ] `docs/workspaces.md`, `docs/rendering.md`, `docs/actions.md` ("What it writes there") and the
      release notes.
- [ ] Tests on SQLite and Postgres.
