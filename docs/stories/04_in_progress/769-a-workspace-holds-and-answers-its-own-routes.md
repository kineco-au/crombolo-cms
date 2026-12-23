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

- [x] A workspace takes a copy of `components/routes/` when it is opened. A module it has not changed
      follows Main's; one it changed keeps its own and is marked "Changed in Main" when Main moves on.
- [x] With the workspace chosen, the Routes row lists the workspace's routes, and one is made,
      opened, saved, renamed and deleted there under an action's rules.
      `crombolo components new routes/<name> --workspace <name>` writes one into it.
- [x] A request to a workspace's site, and to its preview, is answered by the workspace's routes: one
      it added answers there and not on the live site, one it changed answers as changed, and one it
      removed answers 404 there while the live site still answers it.
- [x] A request's body reaches the route whatever its type, and its answer is passed on as the route
      sends it, no faster than the visitor reads it. A visitor who leaves aborts the route's `signal`.
- [x] A workspace that cannot answer, its process stopped, over its time or its routes not loaded,
      answers 503 naming it, never with Main's answer. A process that stops partway through an answer
      ends that answer, and the live site is untouched.
- [x] Who may call one there is whoever the workspace's site lets in, and each `POST`, `PUT`, `PATCH`
      and `DELETE` is audited on the workspace, as a post to an action is. A read is not.
- [x] A page made, changed, published or deleted through `site().content` in a route on a workspace's
      site is one of the workspace's changes, and Main is untouched. A workspace waiting for
      approval, or holding a staged change, refuses the write.
- [x] The merge view and `crombolo workspace merge --dry-run` list routes first, in words: an address
      added, one taken away, one whose methods or callers changed, one with a protection turned off.
- [x] A merge that takes an address away names each of the site's files containing it, and does not
      go on until told to: the back office asks, and `crombolo workspace merge --yes` refuses
      without `--accept-lossy route-removed`, exiting as blocked and naming the files. Deleting a
      route in the back office asks the same.
- [x] A merge is refused, with nothing written and the route named, where Main's routes would not
      load after it, or would clash with another's, a bundle's or an extension's.
- [x] Merging a workspace that changed a route needs the Code permission. Where a workflow covers
      *Types and code* it is sent for approval and its last approval merges it.
- [x] After the merge the live site answers the new routes with no restart.
- [x] Undo change, copy to another workspace, changed in Main, Update from Main, the diff and the
      conflict view treat a route module as any other file of the workspace.
- [x] `docs/workspaces.md`, `docs/rendering.md`, `docs/actions.md` ("What it writes there") and the
      release notes.
- [ ] Tests on SQLite and Postgres. SQLite passes; Postgres is run by CI.

## Implementation

- **Copy and follow:** `isRoutePath` in `action-modules.ts`; `workspace-schema.ts` copies, follows and merges a route
  module as an action's. `workspace-routes.ts` follows Main's as the workspace's site is asked for a route too, once
  for each change of Main's, so a workspace opened by an earlier release has them with no migration.
- **Row and saves:** `GET <plugin>/api/routes` and `routes/check` in the workspace named; `routes?leaving=<path>` says
  what a delete leaves unanswered. The workspace's component files are held to `routeFilePort`, tried with its own files.
- **Answering:** `workspaceRouted` in `server.ts` runs a workspace's route through the ordinary route pipeline, its
  handler calling the workspace's process (`workspace-routes.ts`, `workspace-route-calls.ts`).
- **Bodies:** `workspace-streams.ts`, the seam 771 uses: `offerRequest`/`receivedRequest` and
  `offerAnswer`/`receivedAnswer` cross a head and a body, a piece of at most 64 KB for each one asked for.
- **Merge:** `route-changes.ts` compares the addresses; `route-removed` is a kind of change accepted by name. The
  back office's section and question are `route-changes.js`, for 770 to sit under.

Defaults taken:

- A route over its time in a workspace is a 503 naming it, where the live site answers 504. It alone does not stop the
  process, unless the process has stopped responding for a page's time.
- With routes that do not load, every address that is not a page, a stylesheet or a script answers 503.
- Rate limits are counted for each workspace apart from the live site.
- A pre-flight to a workspace's host is answered the same whether or not the workspace is there.
- A route module removed or renamed is not itself something to accept: the addresses it answered are. An address
  another route still answers is not asked about.
- Files are named by their last part, components and scripts alone. A page's text and the site's packages are not read.
- *Send for approval* and a merge without approval ask as *Merge* does, "Send Spring for approval?" and "Merge
  Spring?", since they could not be accepted there otherwise. A merge from the list of workspaces opens the merge view.
- Members taken off a route is a badge too, "May be called by anyone".
- `workspace push` and `workspace diff --against <env>` list the route modules as files, not their addresses: that
  site would have to run the code to say.

Tests: `tests/workspace-streams.test.ts`, `workspace-routes.test.ts`, `workspace-route-changes.test.ts`,
`workspace-routes-cli.test.ts`, `tests/browser/workspace-routes.browser.ts`, and cases in `routes-backoffice` and
`workflow-kinds`.
