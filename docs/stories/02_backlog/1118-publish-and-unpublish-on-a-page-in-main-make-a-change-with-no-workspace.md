# 1118 — Publish… and Unpublish… on a page in Main make a change with no workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1114, 1116, 1117, 1149

## Story

As an editor, I want to take a live page down, or put one up, from the page itself, so that a quick change of that kind doesn't start with finding or making a workspace.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

Design board, approved by the maintainer 2026-12-30: <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>, artboards 1, 2, 5 and 8.

Both are wrappers of what a workspace does already: *Unpublish* and *Bring back* on a page in a workspace (story 793), and the workspace's *Scheduling* (`1116`, `1117`). Nothing in Main changes until it is published there.

Since `1148`, what each makes is a change with no workspace, and it opens the change's page (`1149`), not a workspace's. Artboards 5 and 8 are drawn again on that story's board.

## Plan

**What is so today.** *Unpublish* and *Bring back* in a workspace are requests of the publishing route (`publishing.ts`), and the route `:key/live/*page` says whether a person may do each. A page in Main has a line about other people's work on it (`workspace-drafts-line.js`, from `touched/<item>`). It gives whose, and when, and leaves out what others last did over seven days ago. It doesn't say what the workspace does to the page, or its time.

1. **The buttons.** *Unpublish…* or *Publish…* in Main's bar beside `crombolo-edit-in-workspace` (`1114`), and the same two in the tree's menu, by whether the page is live and whether the person may do it there.
2. **What each does,** in one module, `made-for-page.js`: one request, which makes a change with no workspace named after the page and does *Unpublish* or *Bring back* in it, by `1148`'s helper, then the change's page at *Scheduling*. Refused, nothing is left and the reason is said.
3. **A page in several languages** asks which, with the dialog a workspace uses for it, before anything is made. One live in some languages and down in others has both buttons.
4. **The list.** `draftsOf` (`workspaces.ts`) also answers what each does to the item, its time, and whether it is a change with no workspace, whose *Open* leads to its page, and has no limit of days, since a workspace left for a month still changes the page. *In workspaces* takes the place of the line, for the three kinds that have it: pages, media and Library items.

**Settled here.** The name of another person's private workspace is not shown, as story `784` has it: the row says whose it is, with no *Open*. A page never published is one that is down, so it has *Publish…*. The page's own menu in the tree loses Umbraco's *Publish* and *Unpublish* in Main.

**Tests,** the first failing first: `workspace-drafts.test.ts` for what each does, its time, one over seven days old and a private one, on both databases; `made-for-page-model.test.ts` for the buttons by state and right; the browser test.

**What may break.** Pressing twice must not make two changes: the button is off while it works. A page deleted in a workspace is on the list as *Deleted*, and one scheduled there has *Open* and can't be edited.

**Order and size.** M, not S: the list needs the server. After `1114`, `1116`, `1117` and `1149`. The list needs only `1114`, and can be built then, with changes with no workspace added after `1148`.

## Acceptance criteria

- [ ] The bottom bar of a page in Main holds, beside *Edit in workspace*, *Unpublish…* where the page is live and *Publish…* where it is down. The same two are in the page's menu in the tree.
- [ ] Each makes a change with no workspace, named after the page, that takes the page down or brings it back as *Unpublish* and *Bring back* do in a workspace, and opens its *Scheduling* on the change's page (`1149`).
- [ ] Main is unchanged until the button in *Scheduling* is pressed. A change left there stays, is listed as waiting and not among the workspaces, and can be discarded.
- [ ] A page in Main lists the workspaces, and the changes with no workspace, that change it: the name of each, what it does to the page, who works in it, its time where it has one, and *Open*. One the person may not open says only whose it is, what it does and its time.
- [ ] Someone who may not publish the page isn't offered either item.
- [ ] A page a workflow covers goes the same way, and its change is sent for approval from *Scheduling*.
- [ ] A browser test takes a live page down at a time from Main, and puts one up now until a time.
- [ ] No new `crombolo` command: `content unpublish` and `content bring-back` with `--workspace`, then `workspace publish`, do the same (`1120`). No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes.
