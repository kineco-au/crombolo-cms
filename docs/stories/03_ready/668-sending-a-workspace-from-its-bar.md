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
  time", "Send", "Waiting for approval", "Withdraw", "Sent back", "See changes".

## Acceptance criteria

- [ ] The send dialog lists each covering workflow with what it covers in this workspace; a
      refusal from the rehearsal or the permission check (`665`) is shown in the dialog, naming
      each thing to settle.
- [ ] While sent, every editing control in the workspace is read only and the bar shows its state;
      Withdraw reopens it.
- [ ] The waiting and sent-back panels show each workflow's state, who decided and when.
- [ ] A time schedules the publishes the merge makes (`664`); the waiting panel says when they go
      live.
- [ ] While sent, a banner across the workspace says it is waiting for approval and links to the
      request's summary.
- [ ] The "Changed in Main" line on an item's screen (`679`) has a *See changes* link, read only
      or not, opening that item selected in the Changes list, where Main's and the workspace's
      versions are compared (decided 2026-12-19). Artboard 16, redrawn in the page editor and
      approved 2026-12-19, places the banner and this line under the item's header and tabs, above its
      fields, with *Update from Main* at the line's right end.
- [ ] No new command: `crombolo workspace send`, `withdraw` and `show` (`664`, `667`) cover each
      operation here.
- [ ] Accessible as story `275` requires.
- [ ] Tests: the dialog's model; a browser test of send, wait, withdraw and sent back.
- [ ] `docs/workspaces.md`; release notes.
