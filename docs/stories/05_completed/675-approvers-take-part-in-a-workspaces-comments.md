# 675 — Approvers take part in a workspace's comments

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 666, 667

## Story

As an approver, I want to ask about a page in its comments while I review it, so that a question
does not have to be a rejection.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Design board, approved 2026-12-19: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboards 1, 7, 8 and 9.

Only people in a workspace can read and write its page comments (`docs/comments.md`); someone
shown a workspace has no part in them. A merge names each page with open threads
(`open-comments:<page>`) and waits for that to be accepted.

## Decisions

- **Comments sit beside the rejection's note.** The note says why; comments are the conversation.
- **Approvers join** from when a workspace is sent until it merges or is discarded, after it is
  sent back too: everyone who can decide any stage of a covering workflow.
- **Comments stay open while the workspace is read only.**
- **One thread, one reply field** in the panel: no separate box beside it. A page with no comments
  shows one field, which starts the thread; a thread on a field starts from the field.
- **An open thread blocks nothing.** A merge closes the threads still open.

Taken 2026-12-19, planning this story:

- **Merged threads are kept, read only,** not deleted with the workspace: they stay with the page
  until it is deleted for good, and a discarded workspace's go with it as today.
- **They are read on the page's Info tab,** reorganised (artboard 20): *General* is a section at the
  top, then *Changes* lists everything that changed the page, newest first: each merged workspace
  (who sent it, when, with tabs *Changes* and *Comments*) and each save or publish made directly in
  Main (who, when, what changed). Each shows every field before and after, with *See changes*
  opening the full comparison. Five a page, paged underneath.
- **Loaded on demand:** the list reads only each change's heading, who, when and its counts. Each
  starts folded; opening one reads its fields, and choosing *Comments* reads its threads.
- **Umbraco's own *History* box comes off the Info tab,** which the list replaces; through a seam in
  the fork, as story `679`'s was.
- **On the command line,** `crombolo content comments <page> --merged` (paged as other lists are) lists them.

**Design:** Artboards 18 (comment counts) and 20 approved 2026-12-19. Words: "General", "Link", "Changes", "Saved in Main", "Published in Main", "Merged <date> · sent by <name>", "<n> changes", "<n> comments", "Changes (<n>)", "Comments (<n>)", "See changes", "Resolved", "Goes live <date>", and for screen readers "Previous page", "Next page".

## Acceptance criteria

- [x] An approver of a sent or sent-back workspace reads, writes, answers, resolves and reopens
      its comments, can be mentioned, and hears of replies as anyone in the workspace does; that
      ends when the workspace merges or is discarded.
- [x] Writing a comment is allowed while the workspace's content is read only.
- [x] The panel beside a page, in review and for the owner, is the thread with one reply field.
- [x] The request and the workspace's list show each page's comment count, which opens the page.
- [x] A merge closes open threads and no longer raises `open-comments`; `--accept open-comments`
      is accepted and ignored until 1.0, and story `619` gains its removal.
- [x] A merge keeps the workspace's threads, read only, listed on the page's Info tab with
      what each changed, among the page's saves in Main, newest first, and by `crombolo content comments <page> --merged`; a discard deletes them.
- [x] `crombolo content comments|comment … --workspace` works for an approver by the same rule.
- [x] Tests on both databases: an approver's access before, during and after; a comment while read
      only; the merge closing threads; a browser test of the panel in review.
- [x] `docs/comments.md`, `docs/workspaces.md`; release notes.

## Implementation notes

- **Who takes part:** `packages/server/src/workspace-approvers.ts` (`approverIn`): the
  workspace is open, its latest request waits or was sent back, and the person is in a group
  that approves any stage of a workflow of that request. `page-comments.ts` lets them in where
  it let in people of the workspace (`takesPart`), so mentions, replies and the Inbox follow.
  `workspaces.ts` `looksRound` extends story 667's look round to a sent-back workspace's
  approvers, read only, listed to them as `reviewing`; the back office's read-only guard holds
  for a workspace looked round as well as one sent.
- **Merge:** `node-operations.ts` no longer finds `open-comments`; `OPEN_COMMENTS` is kept, taken
  in `accept` and ignored (story `619` already had its removal). `workspace-merge-run.ts` calls
  `keepMergedComments` (`repositories/page-comments.ts`) after it records the change: open
  threads are resolved in the merger's name, their Inbox notices marked read, and every thread
  stamped with the run's id (`page_comment_thread.change_id`, migration 143
  `AddMergedComments`, release 0.106.0). `closeMerged` no longer deletes the comments; a
  discard does as before. A partial merge (`only`) keeps nothing yet, as the workspace stays.
- **Reading kept threads:** `GET comments/merged?page&skip&take` and
  `crombolo content comments <page> --merged [--limit --offset]`, readable by anyone who may
  read the page.
- **Counts:** `GET comments/counts` with the workspace header answers `{ pages }`; the request
  (`workspace-review.js`) and the Changes list (`workspace-changes.js`, a count in each row and
  a button on the one chosen) show them, and choosing one switches to the workspace and opens
  the page with the panel (`commentsState.openPage`).
- **Panel:** `comments-panel.js` drops the separate box at the top; after the threads comes the
  one field that starts the page's thread, shown only while the page has no thread of its own
  (`startsThread`), or the field a field's mark started.
- **Info tab:** `packages/server/src/page-changes.ts` gathers a page's merges
  (`content_transfer_run`/`_change`, the request's sender and publish time by `change_key`)
  and its versions saved outside them, newest first, at `content/{key}/changes` (with
  `/{id}` and `/{id}/comments`) in the History routes. `page-changes.js` (registered by
  `history-views.js` as an info app) shows it, folded, reading each part as it is opened;
  `page-changes-model.js` holds the words. Fork commit `535761cd` on `umbraco/crombolo`
  (not pushed) makes the document Info view one column, General first as a section with the
  page's link, the info apps below.
- **Tests:** `tests/approver-comments.test.ts`, `tests/page-comments.test.ts`,
  `tests/workspace-requests-cli.test.ts` (story 675 case), `tests/comments-model.test.ts`,
  `tests/page-changes-model.test.ts`; browser `tests/browser/approver-comments.browser.ts`,
  written and not yet run. Two story 666/667 tests in `tests/workspace-request-marks.test.ts`
  now expect a sent-back workspace still looked round by its approvers, until it is discarded
  (decision 2).

### Decisions taken while building

1. Approvers are those of the latest request while it waits or was sent back, any stage of any
   of its workflows; withdrawing the request ends their part.
2. Approvers of a sent-back workspace look round it read only, listed as `reviewing`, so they
   can open its pages to comment (667 allowed this only while it waits).
3. Kept threads are read by anyone who may read the page.
4. A merge resolves open threads in the name of whoever merged, and marks their Inbox notices
   read.
5. A page's count is every comment on it in the workspace, resolved ones too.
6. The panel keeps its Open/Resolved filter and folded threads.
7. A merge never sent names whoever merged it as "sent by".
8. Take-downs, which make no version, are not listed in Changes.
9. Umbraco's *History* box was already off the Info tab (story 592); its *Links* box comes off
   too, since *General* names the link.
10. The CLI's `--merged` output adds `total`, `offset` and `truncated`, optional in the spec.

### Words beyond the board

- "Comment on the page" and "Comment" for the field that starts the page's thread (the panel's
  words before this story), and "1 comment" for a count of one.
- "Published" and "Yes" for a change's publish row; "Pages" names the pager for screen readers.
- CLI: "<workspace>, merged <date>, sent by <name>" above each merge's threads.

### Differences from the board

- The page's thread starter keeps the panel's earlier words rather than a new placeholder.
- Rows in a change show the field's name with its language in brackets where it varies.
