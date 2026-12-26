# 849 — A rejection is a conversation

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.114.0
**Depends on:** 675, 842

## Story

As someone whose workspace was sent back, I want to answer each rejection where it was made, so that the approver reads
why as they look at it again.

## Context

A rejected item takes one note (story `666`), shown under it. The person who sent the workspace can't answer it: they
undo the change, or send the workspace again with one note for all of it.

Pages have comment threads, in a panel at the side ([`comments.md`](../../comments.md)), which approvers take part in
(story `675`). A thread belongs to a page or one of its properties, so what a workspace takes away, a type and a media
item have none.

**Decided** (2026-12-26): each rejection is a thread in that panel, and the list shows only how many comments it has. A
reply box under each item, one on the send screen, and one thread for the whole workspace were not chosen.

**The design** was approved on 2026-12-26:

- *Reject* opens the panel beside the request, ready to say why. It replaces the note under the item.
- A row says "1 comment", or "2 comments, 1 new", which opens the panel at its thread. The list stays where it is.
- The sender answers in the panel, then sends the workspace as now.
- *Reject* stays on when it is sent again, until the approver accepts or the item has changed, as now.

## Acceptance criteria

- [x] The design is approved.
- [ ] Every rejection can have a thread: a page, a Library item, media, a type, a file, and what a workspace takes away.
- [ ] *Reject* opens the panel at that item. Saying why is optional: closed without a comment, the item is still rejected.
- [ ] The request, the review bar and the *Sent back* view show each item's count, and how many are new to the reader. None
      shows a note under the item.
- [ ] The person who sent it, and whoever else is in the workspace or approves it, can reply. A reply reaches the Inbox of
      those in the thread, and their e-mail if they turned it on, and opens the request at that thread.
- [ ] Accepting the item, or undoing the change, resolves its thread. Rejecting it again opens the same one. It has no
      *Resolve* of its own, and the server refuses one.
- [ ] The approver's note on the whole workspace is as now.
- [ ] A page's rejection thread shows with its other comments, marked as a rejection.
- [ ] Publishing keeps a page's threads with the page, as now, and the others with the published workspace, read only.
- [ ] A note made before the upgrade becomes the first comment of its thread, by whoever made it, when they made it.
- [ ] `crombolo approvals mark --reject --note` starts the thread. `crombolo workspace comments` lists a workspace's threads
      and `crombolo workspace comment --reply` answers one, here and with `--profile`, with `-o json`, each run by a test.
- [ ] A program that reads or sets `note` on a mark goes on working: it is the approver's first comment.
- [ ] The migration is undone and tested as the others are. `docs/comments.md`, `docs/workflows.md` and
      `docs/remote-protocol.md` say so, with tests on SQLite and Postgres and release notes.
