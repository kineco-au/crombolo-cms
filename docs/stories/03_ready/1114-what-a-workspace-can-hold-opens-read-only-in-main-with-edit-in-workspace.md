# 1114 — What a workspace can hold opens read only in Main, with Edit in workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** —

## Story

As an editor, I want a page in Main to show me what is live and offer to edit it in a workspace, so that nothing I type goes live, or is lost, by accident.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

Design board, approved by the maintainer 2026-12-30: <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>, artboard 1.

Pages, media, Library items, types and code, and the settings a workspace can hold. A site with `mainWorkspaceOnly` set already asks for a workspace when Main is changed (`workspaces.js`, `workspace-gone.js` in the plugin): this is that, on every site, and seen before anything is typed.

What no workspace holds is changed in Main as now: users and groups, hostnames, webhooks, workflows, and the rest that `docs/workspaces.md` lists as Main's alone.

## Acceptance criteria

- [ ] In Main a page, a media item, a Library item, a type, a template or other code file, and a setting a workspace can hold each open with their values as text and nothing to type in, and with no *Save*, *Save and publish*, *Publish* or *Schedule*.
- [ ] *Edit in workspace* lists the workspaces the person may work in that can still be changed, those that already change the item first, then *New workspace*. A scheduled workspace is not offered. Choosing one opens the same item there, ready to edit.
- [ ] *New workspace* makes one named after the item, with a number added where the name is taken, and opens the item in it.
- [ ] Making, copying, moving, sorting and deleting in Main's trees, restoring from the recycle bin and emptying it, each ask for a workspace the same way and are then done there.
- [ ] Someone who may neither work in a workspace nor make one sees the item read only, with no button that would be refused.
- [ ] What no workspace holds is changed in Main as before, shown by a test for each kind.
- [ ] A read-only value is read out as one by a screen reader, and every button is reached by keyboard.
- [ ] Words are short and in sentence case, with no hint text, and nothing is asked with the browser's own dialogs.
- [ ] A browser test opens a live page in Main, takes *Edit in workspace*, *New workspace*, changes a field and saves it there, and finds Main as it was.
- [ ] No new `crombolo` command: it takes buttons away, and the commands are `1120`'s. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes.
