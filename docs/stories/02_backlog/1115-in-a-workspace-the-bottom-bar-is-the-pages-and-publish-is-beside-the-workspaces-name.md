# 1115 — In a workspace the bottom bar is the page’s, and Publish is beside the workspace’s name

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1114, 1116

## Story

As an editor, I want the buttons at the bottom to be about the page I'm on and the workspace's Publish to be in one place on every screen, so that I never wonder which of the two a button means.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

Design board, approved by the maintainer 2026-12-30: <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>, artboards 3 and 4.

Today a page in a workspace has *Save* and *More* at the bottom (`workspace-bar-model.js`, story 793), and the workspace is published from its own screen or the workspace menu. With no *Publish* in Main, someone who looks for it where Umbraco has it must be led to it.

## Plan

**What is so today.** The bar at the bottom is already the page's: *Save*, *Save and preview*, and *More* (`workspace-bar.js`). The workspace's name and its buttons are in the strip on every screen under Content: Pages, Components, Media, Library and Translation (`content-strip.js`, `workspace-switch.js`). No other section has a workspace. The message after a save names the workspace only for a save that came from Main (`saved-in.js`); the rest say Umbraco's “Document saved”.

1. **Beside the name** (`crombolo-workspace-controls`): how many changes, then one button from `mainButtonFor`. It reads *Publish*, with *Publish…* and *Schedule…* beneath it, or *Send for approval* where a workflow covers it. Each opens the page of the workspace at `crombolo-scheduling` (`1116`), by `showWorkspace(key, 'publish')`; *Schedule…* adds the choice *At a time* to the address.
2. **Where it waits,** the name is followed by *Scheduled* with its time, or *Waiting for approval*, from `GO_LIVE_TAGS`, and there is no *Publish*. Change of time and unscheduling are in the section, so their icons go from the strip.
3. **The message.** `saved-in.js` speaks after every save in a workspace, of any kind, in place of Umbraco's: “Saved to <workspace>” with *Publish…*. One for each save, also where a screen saves a type and its file together.

**Settled here.** *Save and preview* stays in the bar: it is the page's. The strip's *New workspace*, *Share* and *Delete* stay, as nothing decided takes them away. Someone who may not publish the workspace sees the button as `1138` has it, and until that is built, as today. An empty workspace has no button.

**Tests,** the first failing first: `workspace-bar.test.ts` and `workspace-backoffice.test.ts` for the button and its words in each state; the `saved-in` model for a page, a media item, a type and a template; the browser test. No data is touched, so neither database is.

**What may break.** Umbraco's own message is hidden by `quietly`: check that a save that fails still says so. The strip is narrow on a small screen, where the count goes first.

**Order and size.** M. After `1114` and `1116`. The button is a workspace's: a change with no workspace (`1148`) has its own page (`1149`). It shares `workspace-switch.js` with `1138`, which comes after.

## Acceptance criteria

- [ ] On every screen of a workspace (Pages, Components, Media, Library and Translation), beside its name: how many changes it holds, and *Publish*, with *Publish…* and *Schedule…* beneath it. Each opens the workspace's *Scheduling* (`1116`), *Schedule…* with *At a time* chosen.
- [ ] The bottom bar of a page in a workspace holds *Save*, *Save and preview*, and *More* with *Unpublish* or *Bring back*, and nothing of the workspace's.
- [ ] The message after a save says which workspace it was saved to and offers *Publish…*, which leads to the same place.
- [ ] A workspace that is scheduled or waits for approval shows that beside its name, and its pages are read only as now.
- [ ] Where a workflow covers what the workspace holds, the button reads *Send for approval*.
- [ ] The line “Goes live when <workspace> is published” stays as it is.
- [ ] A browser test saves a page in a workspace and reaches *Scheduling* from the message, and from the top of a media screen and a type's screen.
- [ ] No new `crombolo` command: it moves buttons. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes.
