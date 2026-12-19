# 666 — A request in the Inbox, with each item marked

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 1.0
**Depends on:** 664

## Story

As an approver, I want one Inbox item for a workspace that shows what is mine to decide and lets me
accept or reject each item, so that the owner knows exactly what to fix.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Design board, approved 2026-12-19: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboards 1 and 4.

## Decisions

- **No part approval.** A workspace is approved whole or sent back whole.
- **Marks are optional.** An approver may approve without marking; any rejection blocks Approve and
  makes Send back the main button. A rejection's note is optional.
- **Each workflow's changes are grouped** under it. Another workflow's items are shown with that
  workflow's state and cannot be marked. What no workflow covers is listed as *Under no workflow*.
- **A mark is the stage's** (taken 2026-12-19, planning this story): one mark per item per stage,
  seen by every approver at that stage, the latest made standing. Any rejection at the stage blocks
  Approve for all of them. Marks are kept against the workspace, with the item's version, so they
  carry to the next round (`667`).
- **Words, approved:** "Workspace for approval", "Yours to decide", "Look round its site", "Under
  no workflow", "Accept", "Reject", "Note", "Approve", "Send back", "Waiting", "Approved".

## Acceptance criteria

- [ ] The Inbox lists one item per workspace request, for the approvers of its current stages, and
      counts it once.
- [ ] The request shows who sent it, when, their note, each covering workflow with its stage and
      state, and the changes grouped as above, each with what happens to it and Compare.
- [ ] Accept and Reject on each item of the approver's own workflow; a mark is kept per approver
      stage and survives leaving the page. A rejected item takes a note.
- [ ] With any rejection, Approve is refused by the server too, not only disabled.
- [ ] Sending back carries the marks and notes to the owner (`667` shows them).
- [ ] `crombolo approvals show <workspace>` lists the same groups and marks, and `crombolo
      approvals mark <workspace> <item> --accept|--reject [--note]` sets one.
- [ ] Accessible as story `275` requires; no helper text beyond the words above.
- [ ] Tests: the request's model on both databases; a rejection refuses approval; the Inbox count;
      a browser test of marking and sending back.
- [ ] `docs/workflows.md`, "In the backoffice"; release notes.
