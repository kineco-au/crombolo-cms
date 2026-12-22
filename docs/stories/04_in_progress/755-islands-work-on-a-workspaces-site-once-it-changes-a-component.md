# 755 — Islands work on a workspace's site once it changes a component

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L
**Depends on:** none

## Story

As a developer changing components in a workspace, I want the site's islands to work on the
workspace's site, so that I can see and try a page as it will be once merged.

## Context

Found building story `738`, 2026-12-22, and reproduced on `main`. Once a workspace has changed any
component it runs its own code, and then:

- A page with a `'use client'` component is a 500: "A React element was rendered in a page
  template…".
- A page with only `<Island name="…">` is drawn, but
  `/crombolo/islands/<generation>/manifest.json` is a 404, so the island never mounts.

`createWorkspaceViews` (`packages/server/src/workspace-views.ts`) builds its `ViewSnapshots` without
the `transform` (`islandTransform`) and `beforeSwap` (`buildIslands`) that `core.ts` gives Main's,
and the node's `islandFile` looks only in Main's `componentsCacheDir`. Islands (story `209`) are
older than a workspace's own process (stories `377`, `378`, 2026-11-20) and were not carried over.
Adding the transform alone would swap the 500 for an island that silently does nothing.

## Decisions

Taken 2026-12-22, the first asked on its own:

1. **A site that builds its islands with Vite** (`islands.manifest`): once a workspace changes a
   browser component, Crombolo builds all of that workspace's islands from its code, never some of
   them, since two builds on a page are two copies of React. Until then the workspace uses Main's
   Vite files. A component that needs a Vite plugin may not build, and is decision 3's. With
   `islands.devServer`, in development, the same holds: the dev server has Main's files.

Settled from the code, told to the maintainer:

2. **Where it is built:** as Main's are, once for each generation of the workspace's views and only
   where it has client modules, in a short-lived process so that its memory is given back. Measured
   against story `698`'s 512 MB before it is settled.
3. **A build that fails** leaves each island's fallback and logs why, as Main's does.
4. **Its files** are served inside the workspace's own site, to someone let into it.

## Acceptance criteria

- [x] A test first shows both failures above.
- [x] A `'use client'` component and an `<Island>` draw and mount on a workspace's site, in its
      preview and through its preview link, with the workspace's version of the component.
- [x] A workspace's island files are served inside its own site only, to someone let into it.
- [x] On a site that builds its islands with Vite, a workspace that changed no browser component uses
      Main's files, and one that did has all its islands built by Crombolo; a test of each.
- [x] A build that fails leaves the page drawn with the fallbacks, and the log names the component
      and why.
- [x] An island's action posts to the workspace (story `724`), and its cart's checkout is Crombolo's
      (story `738`).
- [x] The memory and time a build takes in a workspace's process are measured and in the docs.
- [x] No command: an island is seen in a browser.
- [ ] Tests on SQLite and Postgres, and a browser test of an island mounting on a workspace's site.
      The files of what was touched pass on SQLite (below); Postgres and the browser test,
      `tests/browser/workspace-islands.browser.ts`, are written and not run: CI runs them.
- [x] `docs/workspaces.md`, `docs/rendering.md` and the release notes.

## Implementation

Built on `story-755`, 2026-12-22. No migration.

- **The views** (`createWorkspaceViews` in `workspace-views.ts`) take `islandTransform`, and ask for
  each generation's islands in `beforeSwap`, as `core.ts` does for Main. A workspace's updates run
  one after another, so a page asked for while its islands build waits for them and is never drawn
  from half a tree. Its folder of sources is emptied when its process starts, so nothing it has
  removed since is built.
- **The build** (`island-builds.ts`) is asked of the node by the workspace's process, by the
  generation's hash alone: the node works out the folder. It runs `island-build-child.ts`, a process
  for one build. One build runs at a time on a node (`inBuildTurn`), Main's own included, which goes
  first of those that wait. It has half a render's time, its wait included, and is stopped with the
  workspace's process. Its memory is counted with the previews' (story `699`).
- **A failure** is logged by the node, naming the workspace, the component with its line, and why.
  `buildIslands` left out the file for a module that could not be found, so Main's log names it now
  too.
- **Its files** (`islandFile` in `server.ts`, and in `workspace-sites.ts`) are looked for in Main's
  folder and then in the workspace's own, only while its site or preview is being served, and are
  `private, no-store`. A node without them brings the workspace's views up to date first
  (`bringViews` in `workspace-processes.ts`), as the page may have been drawn by another.
  `/crombolo/islands/…` and the loader are the workspace's site's where the back office is at
  `/crombolo` (`besideWorkspaceSites`), which a closed site needs too.
- **With Vite** `changesBrowserCode` (`islands.ts`) says whether the workspace changed a client
  module, one under `client/`, or a file either imports, taken away included. Until it has, its
  pages name Main's manifest; a workspace that changed no component named one that was not there.

Memory and time, on one CPU of an Apple silicon machine (arm64) in a 512 MB Linux container:

| | Held, one build | After 40 builds | Time |
| --- | --- | --- | --- |
| a process for each build | 27 MB more (31 with 21 islands) | as before the first | 85 ms |
| the workspace's own process | 14 MB more (19) | 46 MB more (50) | 20 ms |

The first build costs less in the workspace's own process, but each save adds to it, and that
process is stopped past 256 MB on a 512 MB instance. In story `698`'s test a workspace's page with
its islands built held 371 to 397 MB of the 512 in six runs, and the site was never close to its
limit; the code before the change held 371 and 386 in two.

Limits:

- A `'use deferred'` part is still drawn in the page on a workspace's own site, as before.
- On a closed site with the back office at `/crombolo`, the other scripts under it
  (`/crombolo/forms.js`, `/crombolo/deferred.js`, `/crombolo/bundle.js`) are still refused to someone
  let into a workspace by a link; forms work without theirs.

Words a person sees: none in the back office. In the log: "The islands of the workspace "Spring
sale" did not build; its pages show each island's fallback: …".

Tests, on SQLite: `workspace-islands` is new. Run on the code before the change, its 12 tests of a
site all failed, two of them with the story's 500 and 404. With the change, 354 pass in the 26
files nearest it; then, with a closed site's added, 32 pass in `workspace-islands` and `islands`.
Islands were seen to mount, count and post in Chromium by a throwaway script, on a workspace's site
and through its preview link, and a failed build's page to keep its fallbacks. The full suites,
Postgres and the browser suite are not run here.
