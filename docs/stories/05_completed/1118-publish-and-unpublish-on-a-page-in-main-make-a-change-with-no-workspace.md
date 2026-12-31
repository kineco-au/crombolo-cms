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

- [x] The bottom bar of a page in Main holds, beside *Edit in workspace*, *Unpublish…* where the page is live and *Publish…* where it is down. The same two are in the page's menu in the tree.
- [x] Each makes a change with no workspace, named after the page, that takes the page down or brings it back as *Unpublish* and *Bring back* do in a workspace, and opens its *Scheduling* on the change's page (`1149`).
- [x] Main is unchanged until the button in *Scheduling* is pressed. A change left there stays, is listed as waiting and not among the workspaces, and can be discarded.
- [x] A page in Main lists the workspaces, and the changes with no workspace, that change it: the name of each, what it does to the page, who works in it, its time where it has one, and *Open*. One the person may not open says only whose it is, what it does and its time.
- [x] Someone who may not publish the page isn't offered either item.
- [x] A page a workflow covers goes the same way, and its change is sent for approval from *Scheduling*.
- [x] A browser test takes a live page down at a time from Main, and puts one up now until a time.
- [x] No new `crombolo` command: `content unpublish` and `content bring-back` with `--workspace`, then `workspace publish`, do the same (`1120`). No operation added, so nothing joins the pairs and sequences of `938`.
- [x] Release notes.

## Implementation

**What failed first.** `made-for-page.test.ts`: every test, as `asChange` was not read and `in-main` was no route. `workspace-drafts.test.ts` and `workspace-backoffice.test.ts`: no `does` or time, and another person's workspace a month old was left out. `made-for-page-model.test.ts` had no module to load. `main-read-only-model.test.ts`: Umbraco's *Unpublish* was still in the tree's menu in Main.

**Found on the way.** A workspace that only takes a page down, or only brings it back, has no version of it, so it was never listed on the page. `drafts` reads `workspace_document` too, and gives such a one the time its workspace was opened.

**Built.**

- `publishing/unpublish` and `publishing/bring-back` take `asChange` (`publishing.ts`, `madeAsChange`), done by `inOneStep`. A page live already, or not live, is refused before anything is made.
- `GET workspaces/in-main` says which button a page has, for many pages at once, so that a tree asks once.
- `made-for-page.js`, `made-for-page-model.js` and `main-standing.js` are the buttons, and `in-workspaces.js` is the list, in place of `workspace-drafts-line.js`.
- `touched` says what each does with the words of `change-does.ts`. The `does` of `1148`, a list of its own words that was never released, is gone. A page put back up in one language is "brought back", where it was "edited".

**Choices.**

- **Who is offered them:** the rule a page in a workspace has (`793`), so a workflow whose approval covers the act stands in for the right to it. A writer is offered *Publish…* on a page covered so, and sends the change for approval. Without a workflow they are offered neither.
- **In a workspace** the list stays, without the workspace the tab is in, as the line it replaces did.
- **Decided by the maintainer, 2026-12-31:** *In workspaces* stays on a page opened in a workspace, without the workspace it is opened in, though the board draws it only in Main. That is where someone needs to know that another workspace changes the page.
- **The way back** from the change's page is *Back to* the page it was opened from, as the board has it. Opened from anywhere else it is *Back to Changes*.
- **One language** is not asked about.

**No operation is added.** Each is `unpublish` or `bring-back` in a workspace, which `938` has already, so nothing joins its pairs and sequences.

**Tests.** `made-for-page.test.ts`, `made-for-page-model.test.ts`, `workspace-drafts.test.ts` and `tests/browser/made-for-page.browser.ts`, which has a page in two languages too. `own-drafts.browser.ts` and `workspace-drafts-line.test.ts`, about the line that is gone, are removed.
