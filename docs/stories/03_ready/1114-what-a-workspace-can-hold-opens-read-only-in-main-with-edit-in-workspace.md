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

## Plan

**What is so today.** Nothing in Main is read only but on a locked site. The setting `mainWorkspaceOnly` swaps the save buttons (`publish-to-main.js`, registered in `workspaces.js`) and leaves the fields open: what is typed is asked about at *Save*. The way to close them exists four times: a rule on the screen's `readOnlyGuard`, as in `workspace-sent-guard.js`, `content-locked-guard.js`, `media-read-only.js` and `type-read-only.js`.

1. **The rule.** `main-read-only-guard.js`, with a pure `-model.js`, on the pattern of `workspace-sent-guard.js`: on while the tab is in Main, put back as each item loads and as the workspace is chosen. It goes on the kinds of `LOCKED_WORKSPACES` and on types, data types, templates, partial views, scripts and stylesheets. Member types and what `MAIN_ALONE` lists stay out of it. Check each kind for a control that doesn't ask the guard. One found is fixed in the fork, by its seam.
2. **The buttons.** *Save*, *Save and publish*, *Publish* and *Schedule* are given the condition that the tab is in a workspace.
3. **One element, `crombolo-edit-in-workspace`,** in every bar. Its list is the `save-choices` route's (`kindChoices`, `workspaces.ts`), which leaves out what is sent, approved or scheduled. The workspaces that already change the item are put first (`changesThis`). Choosing calls `switchWorkspace`, which opens the same address there.
4. **A free name.** `POST /workspaces` takes a name in use today. It is given `free: true`, which adds the number on the server, from `openNamed`. `1119` and `1121` use the same helper, and `1148` when *Edit in workspace* gives a change a workspace. A change with no workspace (`1148`) takes no name from a workspace, and isn't in the list *Edit in workspace* offers.
5. **The plugin's own screens:** forms, actions, routes, middleware, SEO, media access and synonyms draw their own fields. Each takes the same read-only state, and the same element in place of `crombolo-covered-save`.
6. **The trees.** `covered-prompt.js` already asks for a new workspace and does the action there. It asks before the action, and lists the workspaces as well. A create asks before its screen opens.
7. **Taken out:** `covered-save*.js`, `publish-to-main*.js`, `publish-alone*.js` and their tests.

**Settled here.** A locked site keeps its own line and has no *Edit in workspace*. The server still takes writes to Main until `1119`; nothing in the back office sends one.

**Settled since `1151`** (the maintainer, 2026-12-30): *Restore* asks for no workspace. It makes a change with none, and until `1151` is built the bin stays as it is.

**Decided by the maintainer, 2026-12-30:** *Delete permanently* and *Empty* are done in Main at once, as today, with the rights they ask today (`1152`). No workspace takes a restore or an emptying today: `docs/workspaces.md`, “Which place takes what”, has the bin as Main's alone.

**Decided by the maintainer, 2026-12-30:** workspaces are always on, and a site with `CROMBOLO_WORKSPACES=false` doesn't start until that is taken out (`config.ts`): *CROMBOLO_WORKSPACES=false is no longer supported, as Main is changed through workspaces. Remove it to start the site.* It stops before anything is migrated, so the site can go back to the release it was on. Set to `true`, or not at all, it starts, and the setting does nothing. `crombolo upgrade check` lists it first, as something to do before the upgrade.

**Tests,** the first failing first: `main-read-only-model.test.ts`; `save-choices` for the order and the free name, on both databases; `every-change-has-a-place.test.ts` for what stays in Main; `backoffice-dialogs.test.ts`; then the browser test. `covered-save*.browser.ts`, `covered-prompt.browser.ts`, `publish-alone.browser.ts` and `publish-to-main.browser.ts` are rewritten or go.

**What may break.** A tab open through the upgrade keeps the old buttons until it is loaded again: its save is taken until `1119`, then refused in words. An extension's own screen isn't closed by the rule, and is refused by the server.

**Order and size.** L. First, beside `1116`. It can be built in two parts: the rule, buttons and element on Umbraco's screens; then the trees and the plugin's own screens.

## Acceptance criteria

- [ ] A site with `CROMBOLO_WORKSPACES=false` doesn't start, says what to remove, and has migrated nothing. Without it, or with `true`, it starts. `crombolo upgrade check` finds it before the upgrade. The routes and screens that read the setting don't any more, and it is gone from `docs/configuration.md`.
- [ ] In Main a page, a media item, a Library item, a type, a template or other code file, and a setting a workspace can hold (forms, actions, routes, middleware, SEO, synonyms and media access, and the dictionary, whose own screens `918` does) each open with their values as text and nothing to type in, and with no *Save*, *Save and publish*, *Publish* or *Schedule*. Languages are left as they are: `946` keeps them changed in Main.
- [ ] *Edit in workspace* lists the workspaces the person may work in that can still be changed, those that already change the item first, then *New workspace*. A scheduled workspace is not offered. Choosing one opens the same item there, ready to edit.
- [ ] *New workspace* makes one named after the item, with a number added where the name is taken, and opens the item in it.
- [ ] Making, copying, moving, sorting and deleting in Main's trees each ask for a workspace the same way and are then done there. Restoring from the recycle bin makes a change with no workspace (`1151`), and deleting for good from it, or emptying it, is done in Main at once (`1152`).
- [ ] Someone who may neither work in a workspace nor make one sees the item read only, with no button that would be refused.
- [ ] What no workspace holds is changed in Main as before, shown by a test for each kind.
- [ ] A read-only value is read out as one by a screen reader, and every button is reached by keyboard.
- [ ] Words are short and in sentence case, with no hint text, and nothing is asked with the browser's own dialogs.
- [ ] A browser test opens a live page in Main, takes *Edit in workspace*, *New workspace*, changes a field and saves it there, and finds Main as it was.
- [ ] No new `crombolo` command: it takes buttons away, and the commands are `1120`'s. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes.
