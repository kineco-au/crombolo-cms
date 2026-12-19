# 668 — Sending a workspace from its bar

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 664

## Story

As someone working in a workspace, I want to send it for approval from its bar and see where it
stands while it waits, so that I never have to go looking for my request.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Design board, approved 2026-12-19: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboards 2, 3 and 4.

## Decisions

- **The bar's button** is *Send for approval* where a workflow covers the workspace, and Merge
  where none does.
- **Sending** lists who is asked, takes a note, and merges *When approved* or *At a time*.
- **While it waits** the bar says *Waiting for approval* and offers Withdraw; each workflow shows
  Skipped, Waiting or Approved.
- **Sent back** shows who sent it back, their note and each item's mark.
- **Words, approved:** "Send for approval", "Who is asked", "Note", "Merge", "When approved", "At a
  time", "Send", "Waiting for approval", "Withdraw", "Sent back", "See changes", and on the board
  "Publish", "View request", "Waiting for approval, so it can't be changed." and "Publishes
  <day> <time>".

Approved 2026-12-19, after building: the bar is the workspace strip's buttons and the switch label
(the back office has no dark bar); the sent-back view shows each workflow's state, not each item's
mark (667's); a new read-only rule while a workspace waits. Words: "Withdraw <workspace>?" with
*Withdraw*, "← <workspace>", "Only the person who sent it can withdraw it.", "<n> library items",
"Time". Full SQLite suite: 7477 pass, 0 fail; the browser test runs in CI.

## Acceptance criteria

- [x] The send dialog lists each covering workflow with what it covers in this workspace; a
      refusal from the rehearsal or the permission check (`665`) is shown in the dialog, naming
      each thing to settle.
- [x] While sent, every editing control in the workspace is read only and the bar shows its state;
      Withdraw reopens it.
- [x] The waiting and sent-back panels show each workflow's state, who decided and when.
- [x] A time schedules the publishes the merge makes (`664`); the waiting panel says when they go
      live.
- [x] While sent, a banner across the workspace says it is waiting for approval and links to the
      request's summary.
- [x] The "Changed in Main" line on an item's screen (`679`) has a *See changes* link, read only
      or not, opening that item selected in the Changes list, where Main's and the workspace's
      versions are compared (decided 2026-12-19). Artboard 16, redrawn in the page editor and
      approved 2026-12-19, places the banner and this line under the item's header and tabs, above its
      fields, with *Update from Main* at the line's right end.
- [x] No new command: `crombolo workspace send`, `withdraw` and `status` (`664`, `667`) cover each
      operation here.
- [x] Accessible as story `275` requires.
- [x] Tests: the dialog's model; a browser test of send, wait, withdraw and sent back.
- [x] `docs/workspaces.md`; release notes.

## Implementation notes

- **Where it lives:** the bar is the strip's controls and the switch (`workspace-switch.js`);
  the send and request views are views at Workspaces, as the merge is
  (`?workspace=<key>&view=send|request`, `workspace-request.js`, drawn by `workspaces-page.js`);
  the words and every view model are pure in `workspace-request-model.js` (`requestState`,
  `barLabel`, `mainButtonFor`, `coversWords`, `whoIsAsked`, `refusalOf`, `sendBody`,
  `whenWords`, `partRow`, `requestModel`). `menuFor` takes the state, offering *Send for
  approval* in Merge's place and *View request* once sent.
- **Server, two small answers added:** the send check answers each workflow's covered `items`
  (`whoIsAsked` in `workspace-requests.ts`), and a refusal met once coverage is known carries
  `workflows` too, so the view lists who is asked beside what to settle; `GET /{key}/marks`
  answers `sent`, which the guard, the banner and the Changes panel read. No migration.
- **Sent back** is the last request's state (`GET /{key}/request`'s `past[0]`), read only for a
  workspace sent or covered, so the bar's extra read is limited to those. A workflow ended
  because another sent the request back (`withdrawn`) is shown without a state.
- **Read only:** no back-office guard made a staged workspace read only on an ordinary site, so
  `workspace-sent-guard.js` follows `content-locked-guard.js`'s pattern, on the same
  workspaces (`LOCKED_WORKSPACES`), held while the marks say `sent`; staged workspaces are left
  as they were. The Changes panel disables *Undo change* while read only, as it did *Update
  from Main*.
- **Board differences:** the back office keeps Umbraco's look; the board's dark bar is the
  strip's icon buttons (words as tooltips) and the switch's label. Artboard 4's per-item
  Rejected/Accepted rows are story 667's marks and are not shown here; the sent-back view shows
  each workflow's state.
- **Tests:** the models in `tests/workspace-backoffice.test.ts` (story 668 block); the marks'
  `sent` and the check's `items`/`workflows` in `tests/workspace-requests.test.ts`;
  `tests/browser/workspace-send.browser.ts` (send, wait read only with the banner, withdraw,
  sent back), run in CI.
