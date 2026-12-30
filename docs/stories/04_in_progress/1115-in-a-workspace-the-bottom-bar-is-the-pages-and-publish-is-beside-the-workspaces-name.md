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

- [x] On every screen of a workspace (Pages, Components, Media, Library and Translation), beside its name: how many changes it holds, and *Publish*, with *Publish…* and *Schedule…* beneath it. Each opens the workspace's *Scheduling* (`1116`), *Schedule…* with *At a time* chosen. *Shown by:* `besideName`, in `workspace-backoffice.test.ts`; `workspace-publish-beside.browser.ts`, from a page, a media screen and a type’s. The strip is one element on all five.
- [x] The bottom bar of a page in a workspace holds *Save*, *Save and preview*, and *More* with *Unpublish* or *Bring back*, and nothing of the workspace's. *Shown by:* `workspace-publish-beside.browser.ts`; `workspace-bar.test.ts`.
- [x] The message after a save says which workspace it was saved to and offers *Publish…*, which leads to the same place. *Shown by:* `saved-in.test.ts`; `workspace-publish-beside.browser.ts`.
- [x] A workspace that is scheduled or waits for approval shows that beside its name, and its pages are read only as now. *Shown by:* `barLabel` and `besideName` in their tests; `workspace-send.browser.ts`.
- [x] Where a workflow covers what the workspace holds, the button reads *Send for approval*. *Shown by:* `workspace-backoffice.test.ts`; `workspace-send.browser.ts`.
- [x] The line “Goes live when <workspace> is published” stays as it is. *Shown by:* unchanged; `workspace-bar.test.ts`.
- [x] A browser test saves a page in a workspace and reaches *Scheduling* from the message, and from the top of a media screen and a type's screen. *Shown by:* `workspace-publish-beside.browser.ts`.
- [x] No new `crombolo` command: it moves buttons. No operation added, so nothing joins the pairs and sequences of `938`. *Shown by:* none added.
- [x] Release notes. *Shown by:* `docs/release-notes.md`, *Unreleased*.

## Implementation

**The failing tests first** (`3e2c60080`): `saved-in.test.ts` and `workspace-backoffice.test.ts` asked for `savesAnItem`, `savesSaid` and `besideName`, which weren't there, and `barLabel` didn't say a scheduled workspace's time.

`docs/workspaces.md`, "In the back office", has what stands beside the name, and `docs/backoffice-hosting.md` how the message is made.

**Chosen while building.**

- The switch now comes before the icons in the strip, so that the count and *Publish* follow the name as on the board. The count has moved out of the switch.
- A save is known by its request, so a screen of the plugin's own and Umbraco's are treated alike, and a move, a delete, or a version put back is not one. A type and its files are one save (`saves.together`).
- The message waits 300 ms after the last answer, so that several saves sent together are said once. Any success message shown meanwhile gives way to it.
- *Saved in* is now *Saved to* everywhere, a site's own button and a change made from Main included. Where this tab stays in Main, the message has *Open* and not *Publish…*, as before.
- *Settle* went from the strip with *Change times* and *Unschedule*: all three are in *Scheduling*. *Withdraw* and *Change it* stay as icons, as nothing decided takes them away.
- One not published at its time doesn't wait any more, and has *Publish* again.
- The switch's own list keeps *Publish* and *Send for approval*.
- Main had a *Publish* icon that was always off. It has none now.
- Below 900 pixels the count is hidden.

No data, route or command is changed, and no operation is added, so nothing joins the pairs of `938`. No migration.
