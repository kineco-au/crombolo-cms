# 1115 — In a workspace the bottom bar is the page’s, and Publish is beside the workspace’s name

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1114, 1116

## Story

As an editor, I want the buttons at the bottom to be about the page I'm on and the workspace's Publish to be in one place on every screen, so that I never wonder which of the two a button means.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

Design board, approved by the maintainer 2026-12-30: <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>, artboards 3 and 4.

Today a page in a workspace has *Save* and *More* at the bottom (`workspace-bar-model.js`, story 793), and the workspace is published from its own screen or the workspace menu. With no *Publish* in Main, someone who looks for it where Umbraco has it must be led to it.

## Acceptance criteria

- [ ] On every screen of a workspace, beside its name: how many changes it holds, and *Publish*, with *Publish…* and *Schedule…* beneath it. Each opens the workspace's *Scheduling* (`1116`), *Schedule…* with *At a time* chosen.
- [ ] The bottom bar of a page in a workspace holds *Save*, and *More* with *Unpublish* or *Bring back*, and nothing of the workspace's.
- [ ] The message after a save says which workspace it was saved to and offers *Publish…*, which leads to the same place.
- [ ] A workspace that is scheduled or waits for approval shows that beside its name, and its pages are read only as now.
- [ ] Where a workflow covers what the workspace holds, the button reads *Send for approval*.
- [ ] The line “Goes live when <workspace> is published” stays as it is.
- [ ] A browser test saves a page in a workspace and reaches *Scheduling* from the message, and from the top of a media screen and a type's screen.
- [ ] No new `crombolo` command: it moves buttons. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes.
