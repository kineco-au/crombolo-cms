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

- [x] Main's `render`, and `pages` and `check` where they answer a page's content, ask Read on the page at its place, as the workspace's do.
- [x] The path is resolved once, by the renderer's own resolver, and the page it finds is the one checked; a path that resolves to no page is answered without content. That closes the encoded-path case for a workspace's `render` too.
- [x] Tests that fail before the fix: a person held to a start place asking for a page outside it, members-only or not, is refused on Main and in a workspace, by plain and by percent-encoded path.
- [x] No new command: nothing here is an operation; the commands that reach the route answer the same refusal.
- [x] `docs/release-notes.md` carries it under `### Security`.

## Where it is

Built 2026-12-19, uncommitted on `sec-changes`.

- `renderForCheck` and the workspace render (`server.ts`) take a `mayRead(key)` and ask it of the page the renderer resolved the path to, answering `hidden` where it refuses; the routes answer that as "There is no such page." (404).
- Main's `render` (`workspaces.ts`, `sharedRoute`) passes `readsOf(db, principal).page`, so everyone is held to the pages they may read. A workspace's `render` passes it for someone the workspace is shown to, and no longer looks the path up a second way (`pageAt`), which closes the encoded path.
- `pages` and `check` answer a page's address and whether it rendered, not its content, so they are left as they are.
- Test: `tests/change-transfer.test.ts`, "a render held to what the person may read (story 662)": a person whose group starts at another page is refused `/`, which only members see, `/offers` and `/%6Fffers` (encoded), on Main and in a workspace shown to editors, while their own page renders and an address with no page answers without content. It fails on the code before.
