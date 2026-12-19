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
- **They are read on the page's Info tab,** where each workspace merged into the page has a section
  of its own, newest first, with two tabs: *Changes* (each field, before and after, with *See
  changes* opening the full comparison) and *Comments* (its threads, read only). Five workspaces a page, paged underneath. Artboard 20.
- **On the command line,** `crombolo content comments <page> --merged` (paged as other lists are) lists them.

## Acceptance criteria

- [ ] An approver of a sent or sent-back workspace reads, writes, answers, resolves and reopens
      its comments, can be mentioned, and hears of replies as anyone in the workspace does; that
      ends when the workspace merges or is discarded.
- [ ] Writing a comment is allowed while the workspace's content is read only.
- [ ] The panel beside a page, in review and for the owner, is the thread with one reply field.
- [ ] The request and the workspace's list show each page's comment count, which opens the page.
- [ ] A merge closes open threads and no longer raises `open-comments`; `--accept open-comments`
      is accepted and ignored until 1.0, and story `619` gains its removal.
- [ ] A merge keeps the workspace's threads, read only, listed on the page's Info tab by
      workspace with what each changed on the page, and by `crombolo content comments <page> --merged`; a discard deletes them.
- [ ] `crombolo content comments|comment … --workspace` works for an approver by the same rule.
- [ ] Tests on both databases: an approver's access before, during and after; a comment while read
      only; the merge closing threads; a browser test of the panel in review.
- [ ] `docs/comments.md`, `docs/workspaces.md`; release notes.
