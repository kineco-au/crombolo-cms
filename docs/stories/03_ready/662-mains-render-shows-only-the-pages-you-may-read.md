# 662 — Main's render shows only the pages you may read

**Epic:** I — Hardening · **Priority:** should · **Size:** S
**Depends on:** —

## Story

As the owner of a site with pages only members may see, I want the back office to render a page only for someone who may read it, so that the Site area alone does not show every page's content.

## Context

From the security scan of 2026-12-19 (`docs/scans/2026-12-19-scan.md`), finding S2026-12-19-10.

`GET …/workspaces/main/render?path=…` (`workspaces.ts:1327`) calls `sharedRoutes.render`, which is `renderForCheck` (`server.ts:2614`): a page only members may see is rendered as a member of every group its rule names. There is no page Read check, where a workspace's viewer is held to pages they may read (`readsOf`).

Anyone with the Site area gets the HTML: a person kept to a start place, an API client, or a remote sign-in at the content level.

The workspace's own `render` has a related gap, in the report as a low finding (S2026-12-19-13): `mayRead.path` answers true when no page is found at the path, and the check and the renderer resolve the path differently.

## Acceptance criteria

- [ ] Main's `render`, and `pages` and `check` where they answer a page's content, ask Read on the page at its place, as the workspace's do.
- [ ] The path is resolved once, by the renderer's own resolver, and the page it finds is the one checked; a path that resolves to no page is answered without content. That closes the encoded-path case for a workspace's `render` too.
- [ ] Tests that fail before the fix: a person held to a start place asking for a page outside it, members-only or not, is refused on Main and in a workspace, by plain and by percent-encoded path.
- [ ] No new command: nothing here is an operation; the commands that reach the route answer the same refusal.
- [ ] `docs/release-notes.md` carries it under `### Security`.
