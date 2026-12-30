# 1118 — Publish… and Unpublish… on a page in Main open a workspace made for it

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1114, 1116, 1117

## Story

As an editor, I want to take a live page down, or put one up, from the page itself, so that a quick change of that kind doesn't start with finding or making a workspace.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

Design board, approved by the maintainer 2026-12-30: <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>, artboards 1, 2, 5 and 8.

Both are wrappers of what a workspace does already: *Unpublish* and *Bring back* on a page in a workspace (story 793), and the workspace's *Scheduling* (`1116`, `1117`). Nothing in Main changes until the workspace is published there.

## Acceptance criteria

- [ ] The bottom bar of a page in Main holds, beside *Edit in workspace*, *Unpublish…* where the page is live and *Publish…* where it is down. The same two are in the page's menu in the tree.
- [ ] Each makes a workspace named after the page, with a number added where the name is taken, takes the page down or brings it back in it as *Unpublish* and *Bring back* do in a workspace, and opens its *Scheduling*.
- [ ] Main is unchanged until the button in *Scheduling* is pressed. A workspace left there stays, and can be discarded.
- [ ] A page in Main lists the workspaces that change it: the name of each, what it does to the page, who works in it, its time where it has one, and *Open*.
- [ ] Someone who may not publish the page isn't offered either item.
- [ ] A page a workflow covers goes the same way, and its workspace is sent for approval from *Scheduling*.
- [ ] A browser test takes a live page down at a time from Main, and puts one up now until a time.
- [ ] No new `crombolo` command: `content unpublish` and `content bring-back` with `--workspace`, then `workspace publish`, do the same (`1120`). No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes.
