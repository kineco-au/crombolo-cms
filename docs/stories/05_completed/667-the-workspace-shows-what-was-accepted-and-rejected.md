# 667 — The workspace shows what was accepted and rejected

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 1.0
**Depends on:** 666

## Story

As a reviewer looking round a workspace, and as its owner once it comes back, I want every change
to carry its mark where I am working, so that neither of us works from a separate list.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Design board, approved 2026-12-19: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboards 7, 8, 9 and 18.

## Decisions

- **The tree carries the marks:** accepted, rejected, and changed but not marked, told apart by
  shape as well as colour.
- **Reviewing inside the workspace:** a bar on each page the reviewer can decide, with Accept,
  Reject, Next and a count; a page under another workflow shows that workflow's state.
- **After it is sent back:** the workspace's list of changes filters by All, Rejected, Accepted and
  Not marked, each row with its workflow, mark and note; a rejected page shows who rejected it,
  when, and the note above its fields.
- **Marks carry to the next round.** An accepted item nobody touched stays accepted; one edited
  since shows *Changed since* beside its old mark.
Taken 2026-12-19, planning this story:

- **No *Keep it published*.** A rejected take-down is undone with 677's Undo change, as any
  rejected item is; `crombolo workspace undo` covers the command line.
- **Marks in `workspace status`,** not a new `workspace show`: each change with its mark, note,
  workflow and *Changed since*, in text and `-o json`.
- **The filters on 679's Changes list** are drawn as artboard 18, approved 2026-12-19: All,
  Rejected, Accepted and Not marked above the list, each row with its workflow, mark and *Changed
  since*, and a rejected item's box with who, when, the note and *Back to the request*. "None."
  shows when a filter matches nothing.

- **Words, approved:** "Not marked", "Changed since", "Back to the request", "Next", "Sent back", "Rejected", "Accepted", "None.".

## Acceptance criteria

- [x] `workspace-marks` answers each item's review mark with its change mark, and every tree that
      marks changes shows it, with a label a screen reader says.
- [x] "Look round its site" on a request opens the workspace with the review bar; marking there
      and in the request are the same marks.
- [x] The workspace's changes list has the four filters and shows each row's workflow, mark, note
      and *Changed since*.
- [x] A rejected page shows the rejection above its fields, to everyone in the workspace.
- [x] Editing an item after it was marked sets *Changed since*; sending again keeps untouched
      accepted marks and shows the rest to the approver as changed.
- [x] A rejected take-down offers Undo change (`677`).
- [x] `crombolo workspace status <workspace>` lists each change with its mark, note and whether it
      changed since.
- [x] Tests: marks across two rounds on both databases; the tree's marks; a browser test of
      reviewing inside the workspace and of the owner's list.
- [x] `docs/workspaces.md`; release notes.

## Implementation notes

- **No migration.** Marks are 666's `workspace_mark` rows; nothing is cleared between rounds.
- **The review** (`WorkspaceRequests.review`, `packages/server/src/workspace-requests.ts`):
  each change the workspace holds (from `workspaceCoverage`), its covering workflows and the
  mark standing on it (`standingMark`: the latest rejection at any stage, else the latest
  acceptance), with who, when, workflow, stage, note and `changedSince` (the item's version
  differs from the marked one). Null for a workspace never sent; asked only of one with a
  request or a mark, since it costs a merge preview. `GET /{key}/marks` answers it as `review`.
- **Looking round in the back office:** `GET /workspaces` lists a waiting workspace to whoever
  decides it with `reviewing: true`; `choiceFor` (`workspace-choosing.js`) keeps it though they
  are not in it; `createWorkspaceScope` takes `approves` (wired in `server.ts` to
  `requests.approves`) and lets them make GETs in it while it waits, never writes. `marks` and
  `request` joined the reads an approver or administrator may make of a workspace they are not
  in; an editor reading one shown to everyone (story 416) is refused both.
- **Back office:** `workspace-marked.js` (pure: `treeMarkOf`, `treeMarkLabel`, `reviewedRows`,
  `filterPills`, `inFilter`, `markBox`, `rejectionOf`, `reviewBar`, `markedTally`, `itemPath`,
  `byLine`); `item-marks.js` draws a tick in a circle, a cross in a square, or a ring;
  `workspace-review-bar.js` (`crombolo-review-bar`, `crombolo-rejected-line`, shared read of the
  request in full, `backToRequest`), drawn by `crombolo-screen-banner`; the sent banner hides
  while the reader has the bar. `workspace-changes.js` gains the filters, row marks and box;
  `workspace-review.js`'s *Look round its site* switches the tab and opens the first item the
  approver decides (`lookFrom`), and its rows show an old mark beside *Changed since*;
  `workspace-request.js`'s sent-back rows offer *Undo change* on rejected pages and media.
- **Command line:** `crombolo workspace status` reads `workspaces/{key}/marks` and adds each
  change's mark, workflows, note and *(changed since)*; in JSON each change carries
  `workflows`, `mark`, `note`, `by`, `at`, `changedSince` (`reviewRow`, `reviewWords` in
  `support/workspace-requests.ts`).
- **Tests:** `tests/workspace-request-marks.test.ts` (story 667 block: two rounds; an approver
  looking round, read only, marks shared with the request), `tests/workspace-marked.test.ts`,
  `tests/workspace-choosing.test.ts`, `tests/workspace-requests-cli.test.ts` (status), the marks
  answer in `tests/workspace-backoffice.test.ts`; `tests/browser/workspace-marks.browser.ts`
  written, not run here.
- **Decisions taken while building it:**
  1. *Look round its site* opens the workspace in the back office in the same tab (the
     criterion and artboard 8), no longer its rendered site in a new tab.
  2. The review bar shows to whoever decides a current stage, member or not; the waiting line
     and the rejection line give way to it.
  3. The mark that stands for the owner, the trees and the list is a rejection at any stage
     over an acceptance, the latest of each; the bar shows the approver's own stage's mark.
  4. The review shapes replace the tree's dot only once the workspace was sent; a ring is a
     change not marked. Files are under no workflow and not marked.
  5. The by-line is "who, workflow, when" everywhere (artboard 9's order; artboard 18 puts the
     workflow first).
  6. *Undo change* on a rejected page is offered for any rejected item, disabled while it waits;
     after it the page reloads.
  7. *Back to the request* goes to the Inbox for an approver (switching back to Main) and to the
     request view for whoever works in it.
  8. The four filters show once the workspace was sent (a review exists), not only while sent
     back.
  9. `workspace status`'s marks go on each change rather than a separate list.
- **Words beyond the approved:** "N of M marked, K rejected" (artboard 8), *Next ›*, *Note*,
  *Accept*, *Reject*, *Under no workflow*, *Undo change*, *Waiting*/*Approved* (existing);
  screen-reader labels "Accepted in <workspace>", "Rejected, changed since in <workspace>",
  "<Changed>, not marked in <workspace>"; the filters group is labelled "Show"; on the command
  line "Not marked (<workflow>)" and "(changed since)".
- **Differences from the board:** Umbraco's look (uui colours, tags and buttons); per-row
  comment counts (artboards 7 and 18) are story 675's and are left out; *Keep it published*
  (artboard 9) is *Undo change*; artboard 9's "‹ Spring campaign" back link and artboard 7's
  separate list page are not built (the Changes panel is the list); the bar's *Back to the
  request* sits in the review bar, not the workspace strip; notes show in the chosen item's
  box, as artboard 18, not in each row as artboard 7.
