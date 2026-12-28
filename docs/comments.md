# Comments

Editors talk about a page beside it: a thread on the page, or on one of its properties,
answered, resolved and opened again (story 583). An item an approver rejected in a workspace has
one too, whatever it is ([below](#a-rejections-thread-story-849)). Comments are for the people who edit. The
site never renders them, the Delivery API never answers them, and no transfer, export,
pull or change carries them to another site.

## Where a thread lives

- **With the workspace it was written in.** Main has a conversation of its own, and so has
  each workspace. Comments made while working in a person's own unnamed workspace, before
  story 670 removed it, were Main's and stay so.
- **In one language, on a property that has a value in each.** The panel lists every
  language's threads; the mark on a field counts those of the language shown.
- **Until its workspace ends.** An open thread holds nothing back (story 675): a publish
  resolves the threads still open, in the name of whoever published, marks what was waiting in
  the Inbox read, and keeps every thread with its page, read only. A discard deletes them.
  `--accept open-comments`, from when open threads held a publish back, is taken and ignored
  until 1.0 (story `619`).
- **Published, with the page.** The threads a publish kept stay until the page is deleted for
  good. Anyone who may read the page reads them, in its History tab or with
  `crombolo content comments <page> --published`; nobody writes in them.
- **Until its page is deleted for good.** In the recycle bin its comments wait with it, and
  nobody is told of them; restoring the page brings them back.
- A thread on a property its type has since lost stays listed, under the property's alias.

## Who may do what

Anyone who may open the page (*Site*, *Pages* and *Read* on it), and who is in the workspace, can read its
comments, write, answer, resolve and reopen. An author edits and deletes their own; an
administrator deletes any. What a deleted user wrote stays, under the name they had. A whole thread can be deleted by the person who wrote all of it,
or an administrator. CI is refused: a comment is a person's.

**Approvers take part too** (story 675): from when the workspace is sent until it publishes or
is discarded, after it is sent back as well, everyone in a group that decides any stage of a
workflow covering its request reads, writes, answers, resolves and reopens, can be mentioned,
and hears of replies, as someone in the workspace does. Withdrawing the request ends it.
Comments are written while the workspace's content is read only, by its owner and its
approvers alike. Approvers of one sent back look round it, read only, as they do while it
waits.

Anyone else shown a workspace only to look at it is not in it, so has no part in its comments.

## A rejection's thread (story 849)

Each item rejected in a workspace sent for approval can have one thread: a page, a Library item, media,
a type, a file, or something the workspace takes away (`workflows.md`, "What a workspace takes away").

- **It starts with its first comment.** The approver says why, or nobody does, and the item is rejected all the
  same. Until then the item is listed as rejected with no comments, and anyone who may write asks there.
- **One an item, whoever rejects it.** Two approvers rejecting it share the thread, and rejecting it again
  opens the same one.
- **Accepting the item resolves it,** once no other rejection of it stands as it is now, and so does taking the
  rejection back. So does undoing the change, or moving it to another workspace. It has no *Resolve*, and the
  server refuses one (409). An item changed since keeps its thread open until it is accepted.
- **Only a rejected item has one.** A comment on a type, media or a loss never rejected is refused, in the same
  words as for something not there or that the person may not open. A page is commented on as ever, and its
  rejection's thread shows with its others, marked *Rejected*.
- **Who reads and writes** is as for any comment in the workspace, and the item must be one they may open: a
  page, a media item or a Library item under their start nodes, with its section; a loss that is of one page, that page.
  An administrator who has no part in the workspace reads its rejections, as they read its request.
- **Who hears** of a comment: whoever it mentions, whoever wrote in the thread, and every approver whose rejection is on
  the item. The person who sent the workspace isn't told of a rejection's first comment, as they are told it was sent back.
  While the workspace is taken back its approvers can't open it: what is said then waits, and reaches their
  Inbox once it is sent again, without an e-mail.
- **Published,** a page's thread stays with the page and every thread stays with the workspace, read only: by
  whoever was in it, sent it or could decide its request, and administrators. Discarded, they are deleted.
- **A mark's `note`** is the approver's own first comment on the item (`workspace_mark.comment_id`). Editing the comment
  changes the note, and a program that rejects with a `note` writes the comment. The same note again adds nothing.

## Mentions and replies

A person is mentioned by their handle, `@adalovelace` (story 869): *a* to *z*, 2 to 30 letters, no two alike, made
from their name and theirs to change ([`data-model.md`](data-model.md), "A person's handle"). Typing `@`
in the back office offers people by handle and by any part of their name; a handle typed by hand counts as much, there,
with `--text` and over the remote protocol. Service accounts and groups can't be mentioned.

- **What counts:** an `@` that starts a word, followed by somebody's handle, in any case. An `@` inside an e-mail
  address or a web address, or before something that is nobody's handle, is text.
- **Only someone who may open the item there** can be mentioned. A comment naming anyone else isn't posted, and says so by the
  handle that was typed and no more.
- **The mention is the person's,** kept by their key. The text shows the handle they have now, so changing it
  leaves earlier comments with them, and whoever takes the old one gets none. The same holds for a rejection's note.
- **Someone deleted** leaves the handle they last had, as plain words that show nobody and are never anyone else's.
- **Comments from before** handles name people as they did, `@Ada Lovelace`, and keep that when edited.

In the back office a handle shows its person's picture and name when it is pointed at or reached with the keyboard. A mention, and a
reply in a thread someone wrote in, go to their Inbox (`workflows.md`, "In the backoffice"),
in *For you*, and count on its tab until read. Opening one switches to its workspace and
opens the page at the thread. One on a rejection opens the request at it: in the Inbox for an approver, at
Workspaces for whoever works in it. Unfolding a thread, or answering it, reads it.

E-mails of the same are off until a person turns them on, in their profile under *Comments*
or with `crombolo inbox email on`. They go through the queue that page notifications use, so
several within a minute arrive as one, and one read or deleted first is not sent. The link
ends `?comments=<thread>`, which the back office follows as the Inbox does.

## In the back office

The panel beside a page is its threads, each with one reply field; a page with no thread of
its own has one field, which starts it, and a thread on a field starts from the field. A
workspace's request in the Inbox, the review bar, the *Sent back* view and the line on a rejected
item show each item's count, and how many are new to the reader, "2 comments, 1 new". It opens the panel
at the item's thread, the list left where it is; a rejected item with none has *Comment*. With no page open, the panel
lists every thread in the workspace, each under its item's name. The Changes list shows the same counts, and
opens the page, or the request, with the panel beside it. A published workspace shows one count for all of it.

The threads a publish kept are in the page's History tab (story 714): choosing the publish shows what
it changed and, below, its *Comments*, read only, or "No comments.". Any other version has no
*Comments*. The Info tab has *General* at the top, with the page's link, and its other boxes.
Umbraco's *History* and *Links* boxes are not shown: the History tab takes the first's place,
*General*'s link the second's.

## How it is built

- `packages/data/src/repositories/page-comments.ts`: the tables of migration 124,
  `page_comment_thread`, `page_comment`, `page_comment_told` (who heard of a comment, why,
  and when they read it) and `page_comment_email`.
- `packages/server/src/page-comments.ts`: every rule above, for the back office, the remote
  protocol and the Inbox alike. `comment-mentions.ts` works out whom a text mentions, for all of them, from the
  text and what was picked beside it. `page-comments-routes.ts` is the one route table, at
  `<backoffice>/crombolo/api/comments` and in the protocol
  ([`remote-protocol.md`](remote-protocol.md), "Comments").
- Migration 143 (`AddMergedComments`) gives `page_comment_thread` a `change_id`: the publish's
  run that kept it. `keepMergedComments` stamps it as the publish records its change, and the
  page-wide routes leave such threads out; `mergedOf` reads them.
- Migration 174 (`AddRejectionThreads`) lets a thread be on any item: `item_kind`, `item_key` and `item_name`, unique
  in a workspace, with `node_id` 0 where the item is no page. It starts the thread of each note made before, by
  whoever made it, when they made it. A server of the release before may still write one beside this one: `threadNotes`
  (`packages/data/src/rejection-notes.ts`) starts its thread as the workspace's comments are next read.
- `packages/server/src/workspace-approvers.ts`: who approves a workspace, from its latest
  request while it waits or was sent back.
- `packages/server/src/page-merges.ts`: the publishes into a page (`content_transfer_run` and
  `_change`), who published and sent each, and which versions it wrote. The page's history lists
  them, and the History tab reads a publish's threads at `content/{key}/changes/{merge}/comments`
  ([`remote-protocol.md`](remote-protocol.md)).
- `packages/server/src/page-changes.ts`: a page's changes over the protocol, its publishes and the
  versions Main saved outside them, at `content/{key}/changes`.
- Migration 176 (`AddUserHandles`) adds `page_comment_told.handle`: the handle as it is written in the text, null in one
  from before. `wordsNow` (`packages/data/src/handles.ts`) puts in the one the person has as the text is read.
- Every change appends an `inbox` cache instruction, so each node tells its open back
  offices, and an open panel reads its page again.
- In the plugin, `comments-state.js` holds the page open and its threads, and what is said in the workspace a
  screen shows; `comments-count.js` is an item's count or *Comment*;
  `comments-panel.js` is a side panel; `comments.js` gives the mark beside each field,
  through the fork's `umbCromboloHooks.propertyMark`; `mention.js` is a handle in a text and what it shows.

## From the command line

Each takes `--profile` and `--env`, and acts as the person signed in. `--mention` takes a handle, e-mail address, sign-in
name or key; a handle in `--text` needs none.

- `crombolo content comments <page> [--open] [--property] [--workspace]` lists threads;
  `--published` lists those publishes kept with the page, newest publish first, by `--limit` and
  `--offset`. An approver uses `--workspace` as anyone in it does.
- `crombolo content comment <page> --text … [--property] [--culture] [--mention] [--workspace]`
  starts one; `crombolo content comment --reply <thread> --text …` answers one.
- `crombolo content comment edit <comment>`, `resolve|reopen <thread>` and
  `delete <comment or thread>`.
- `crombolo workspace comments <workspace> [--open]` lists a workspace's threads, published or not, and what is
  rejected with no comments. `crombolo workspace comment <workspace> <item> --text … [--mention]` answers a rejected item's, or
  asks about one without. `crombolo approvals mark … --reject --note …` starts it.
- `crombolo inbox` lists mentions and replies with what else waits; `crombolo inbox read
  [<thread>]` marks them read; `crombolo inbox email [on|off]`.
