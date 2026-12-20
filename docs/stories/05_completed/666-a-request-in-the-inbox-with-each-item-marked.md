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

- [x] The Inbox lists one item per workspace request, for the approvers of its current stages, and
      counts it once.
- [x] The request shows who sent it, when, their note, each covering workflow with its stage and
      state, and the changes grouped as above, each with what happens to it and Compare.
- [x] Accept and Reject on each item of the approver's own workflow; a mark is kept per approver
      stage and survives leaving the page. A rejected item takes a note.
- [x] With any rejection, Approve is refused by the server too, not only disabled.
- [x] Sending back carries the marks and notes to the owner (`667` shows them).
- [x] `crombolo approvals show <workspace>` lists the same groups and marks, and `crombolo
      approvals mark <workspace> <item> --accept|--reject [--note]` sets one.
- [x] Accessible as story `275` requires; no helper text beyond the words above.
- [x] Tests: the request's model on both databases; a rejection refuses approval; the Inbox count;
      a browser test of marking and sending back.
- [x] `docs/workflows.md`, "In the backoffice"; release notes.

## Implementation notes

- **Migration 142 `AddWorkspaceMarks`** (`packages/data/src/schema/workspace-marks.ts`,
  release 0.106.0): `workspace_mark`, one row per workspace, workflow alias, stage alias and
  item (`item_kind`, `item_key`, with `item_name` as it was), holding the mark, its note, the
  item's `version`, the request it was made in, who and when; unique on the item at the stage,
  so the latest stands. `WorkspaceMarkRepository` (`forWorkspace`, `set`, `null` taking it
  away). `WORKSPACE_MARKS_REWIND` / `undoWorkspaceMarks` in `tests/support/db.ts`, chained
  before 141's, and in the integration rewind; the four tests listing migrations and the
  three rewinding `key_value` name it.
- **An item's version** is `CoveredItem.version`, set by `workspaceCoverage`: a short sha1 of
  what the workspace holds of the item (each field's value, made, its publish or take-down,
  a pending move or delete, a schedule). A mark whose version differs is `changedSince`; it is
  shown as no mark here (667 shows it) and refuses nothing. The send check's `items` leave the
  version out, so 665/668's answer is unchanged.
- **The service** (`createWorkspaceRequests`, `packages/server/src/workspace-requests.ts`):
  `inFull` (a request by key: `groups`, one per part, `mine` where the reader decides a stage
  now, its items with `where` and the mark at the reader's stage; `uncovered`; `rejected`, the
  items rejected now at the reader's stages), `waitingInFull`, `mark`, `decideMine`,
  `approves` and `mayRead`. Every request view carries `marks`, each standing mark with its
  workflow, stage, item, note, who and when, which is what sending back carries to the owner.
  `decide('approve')` and `decideMine` refuse with the board's words *N rejected: the whole
  workspace goes back* (409) while any item is rejected, on the item as it is, at the stage
  approved; `places` (the Changes panel's `placesOf`) gives each item's place.
- **Routes:** back office `approvals/workspace/{request}` (GET), `…/mark`, `…/approve` and
  `…/send-back` (`approvals-api.ts`, gate `allowed`, refused where content is locked unless a
  staged change, as the remote's are); remote `GET approvals/workspaces/{workspace}` and
  `POST …/mark` (capability `workspace-marks`). The Inbox (`inbox.ts`) lists a workspace's
  request as `kind: "workspace"`, counted under `approval`.
- **Looking without being in it:** the workspace gate (`workspaceOf`) lets whoever
  `approves` it read it unheld while it waits, as an administrator reads one (every read
  route, `open` for *Look round its site*, and `changes/diff` for *Compare*); never a write.
- **Back office:** `workspace-review-model.js` (pure: `reviewModel`, `doesWords`, `tallyOf`,
  `markAfter`, `blockedWords`) and `workspace-review.js` (`crombolo-workspace-review`), which
  `inbox-item.js` shows for a `workspace:<key>` item; `inbox-model.js` lists it. The sent-back
  view (668's `workspace-request.js`) lists each marked item, rejected first with its notes,
  and *Open* (`markedRows`).
- **Command line:** `crombolo approvals show <workspace>` and `crombolo approvals mark
  <workspace> <item> --accept|--reject [--note] [--workflow]` (`support/workspace-requests.ts`:
  `requestInFullLines`, `doesWords`); `crombolo inbox` prints the `workspace` kind.
- **Tests:** `tests/workspace-request-marks.test.ts` (both dialects: the request in full, a
  mark shared at the stage and kept, only one's own workflow's items, a rejection refusing
  approval through both routes and sending back carrying the marks, marks across rounds and
  `changedSince`, the Inbox's one item and count, an approver comparing without being in it,
  the remote's show and mark); `tests/workspace-review.test.ts` (the back-office models);
  `tests/workspace-requests-cli.test.ts` (show, mark, a refused approve);
  `tests/browser/workspace-review.browser.ts` (marking and sending back), run in CI.
- **Decisions taken while building it:**
  1. A mark names its workflow by alias and its stage by alias; one approver deciding several
     stages of a workflow at once marks them all together.
  2. A mark made on an item changed since is not shown as pressed here and does not refuse
     approval; 667 shows it as *Changed since*.
  3. *Approve* and *Send back* in the Inbox decide every workflow the reader decides it in:
     approved in each (rejections checked across all first), sent back through the first,
     which sends all of it back. The command line and remote still take `--workflow`.
  4. Whoever decides a current stage, or decided one, reads the waiting workspace unheld as
     an administrator does, opens its site and compares its changes; nothing else, and only
     while it waits.
  5. The request in full is read by whoever decides or decided it, sent it, works in it, or
     an administrator (others 403); *Everything* and *Done* list workspaces' requests to
     anyone with Approvals, as they list pages' requests.
  6. A new Inbox item kind, `workspace`, listed and counted under the Approvals pill and
     `kind=approval`, so the pills and `--kind` are unchanged.
  7. *Compare* opens the item's cards (Main's and the workspace's, side by side) under its
     row, from `changes/diff`, rather than a view of its own.
  8. The *Note* beside *Approve* and *Send back* stays (the board's sent-back note comes from
     it); a rejected item's *Note* is saved when it is left.
  9. The server refuses a rejected approval in the board's words.
  10. Pressing the mark an item has takes it away (the board's behaviour); the routes take
      `mark: null`. `approvals mark` only accepts or rejects, as the criteria name.
  11. Marks are kept after a merge or discard, and each is in the audit log (*Accepted*,
      *Rejected*, *Unmarked* on the workspace).
  12. The sent-back view shows one row an item: rejected where any stage rejected it, its
      notes joined; *Open* for pages and media.
- **Words beyond the approved:** from the board: *Compare*, *Open*, the tally *N of M
  accepted, K rejected*, *N rejected: the whole workspace goes back*, and *New*, *Publish*,
  *Take down*, *Changed* for what happens; added: *Move* and *Delete* for what happens, and
  refusals: *There is nothing for you to decide in this workspace.*, *You may not see this
  request.*, *"X" is not under a workflow you decide.*, *Nothing called "X" is changed in this
  workspace.*, *More than one change is called "X": give its key.*, *Say which workflow: you
  decide "X" in …*, *A mark is accepted, rejected or null.*, *Name the item to mark.*, *There
  is no such request.*; on the command line *(changed since)* and *This site needs a newer
  crombolo to show/mark a workspace request.*
- **Differences from the board:** Umbraco's look (uui colours; *Yours to decide* a primary
  tag); the comment counts on artboard 1's rows are story 675's and are not shown; *Back to
  the list* is the Inbox's own, on narrow screens; *Compare* opens in place (the board's
  *Open* for a new file is *Compare* too); artboard 4's bar stays 668's strip.

