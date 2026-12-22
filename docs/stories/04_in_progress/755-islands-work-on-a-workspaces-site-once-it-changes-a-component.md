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

- [ ] A test first shows both failures above.
- [ ] A `'use client'` component and an `<Island>` draw and mount on a workspace's site, in its
      preview and through its preview link, with the workspace's version of the component.
- [ ] A workspace's island files are served inside its own site only, to someone let into it.
- [ ] On a site that builds its islands with Vite, a workspace that changed no browser component uses
      Main's files, and one that did has all its islands built by Crombolo; a test of each.
- [ ] A build that fails leaves the page drawn with the fallbacks, and the log names the component
      and why.
- [ ] An island's action posts to the workspace (story `724`), and its cart's checkout is Crombolo's
      (story `738`).
- [ ] The memory and time a build takes in a workspace's process are measured and in the docs.
- [ ] No command: an island is seen in a browser.
- [ ] Tests on SQLite and Postgres, and a browser test of an island mounting on a workspace's site.
- [ ] `docs/workspaces.md`, `docs/rendering.md` and the release notes.
