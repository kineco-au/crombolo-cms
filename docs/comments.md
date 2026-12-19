# Comments

Editors talk about a page beside it: a thread on the page, or on one of its properties,
answered, resolved and opened again (story 583). Comments are for the people who edit. The
site never renders them, the Delivery API never answers them, and no transfer, export,
pull or change carries them to another site.

## Where a thread lives

- **With the workspace it was written in.** Main has a conversation of its own, and so has
  each workspace. A person's own unnamed workspace has none, since nobody else could read
  it: comments made while working there are Main's.
- **In one language, on a property that has a value in each.** The panel lists every
  language's threads; the mark on a field counts those of the language shown.
- **Until its workspace ends.** An open thread holds nothing back (story 675): a merge
  resolves the threads still open, in the name of whoever merged, marks what was waiting in
  the Inbox read, and keeps every thread with its page, read only. A discard deletes them.
  `--accept open-comments`, from when open threads held a merge back, is taken and ignored
  until 1.0 (story `619`).
- **Merged, with the page.** The threads a merge kept stay until the page is deleted for
  good. Anyone who may read the page reads them, on its Info tab or with
  `crombolo content comments <page> --merged`; nobody writes in them.
- **Until its page is deleted for good.** In the recycle bin its comments wait with it, and
  nobody is told of them; restoring the page brings them back.
- A thread on a property its type has since lost stays listed, under the property's alias.

## Who may do what

Anyone with Content who may read the page, and who is in the workspace, can read its
comments, write, answer, resolve and reopen. An author edits and deletes their own; an
administrator deletes any. What a deleted user wrote stays, under the name they had. A whole thread can be deleted by the person who wrote all of it,
or an administrator. CI is refused: a comment is a person's.

**Approvers take part too** (story 675): from when the workspace is sent until it merges or
is discarded, after it is sent back as well, everyone in a group that decides any stage of a
workflow covering its request reads, writes, answers, resolves and reopens, can be mentioned,
and hears of replies, as someone in the workspace does. Withdrawing the request ends it.
Comments are written while the workspace's content is read only, by its owner and its
approvers alike. Approvers of one sent back look round it, read only, as they do while it
waits.

Anyone else shown a workspace only to look at it is not in it, so has no part in its comments.

## Mentions and replies

Only someone who may open the page in that workspace can be mentioned. A mention, and a
reply in a thread someone wrote in, go to their Inbox (`workflows.md`, "In the backoffice"),
in *For you*, and count on its tab until read. Opening one switches to its workspace and
opens the page at the thread. Unfolding a thread, or answering it, reads it.

E-mails of the same are off until a person turns them on, in their profile under *Comments*
or with `crombolo inbox email on`. They go through the queue that page notifications use, so
several within a minute arrive as one, and one read or deleted first is not sent. The link
ends `?comments=<thread>`, which the back office follows as the Inbox does.

## In the back office

The panel beside a page is its threads, each with one reply field; a page with no thread of
its own has one field, which starts it, and a thread on a field starts from the field. A
workspace's request in the Inbox and its Changes list show each page's count of comments,
which opens the page in the workspace with the panel beside it.

A page's Info tab (story 675) has *General* at the top, with the page's link, and *Changes*
below it: each workspace merged into the page and each save or publish made in Main, newest
first, five a page. Each starts folded, so the list reads only who, when and the counts;
opening one reads every field it changed, before and after, with *See changes* for the full
comparison, and a merge's *Comments* tab reads the threads it kept. Umbraco's *History* and
*Links* boxes are not shown: the History tab (story 592) and *Changes* take the first's
place, *General*'s link the second's.

## How it is built

- `packages/data/src/repositories/page-comments.ts`: the tables of migration 124,
  `page_comment_thread`, `page_comment`, `page_comment_told` (who heard of a comment, why,
  and when they read it) and `page_comment_email`.
- `packages/server/src/page-comments.ts`: every rule above, for the back office, the remote
  protocol and the Inbox alike. `page-comments-routes.ts` is the one route table, at
  `<backoffice>/crombolo/api/comments` and in the protocol
  ([`remote-protocol.md`](remote-protocol.md), "Comments").
- Migration 143 (`AddMergedComments`) gives `page_comment_thread` a `change_id`: the merge's
  run that kept it. `keepMergedComments` stamps it as the merge records its change, and the
  page-wide routes leave such threads out; `mergedOf` reads them.
- `packages/server/src/workspace-approvers.ts`: who approves a workspace, from its latest
  request while it waits or was sent back.
- `packages/server/src/page-changes.ts`: a page's Changes list, from its merges
  (`content_transfer_run` and `_change`) and the versions Main saved outside them, at
  `content/{key}/changes` in the History routes ([`remote-protocol.md`](remote-protocol.md)).
  `page-changes.js` in the plugin shows it, and a fork seam makes the Info view one column.
- Every change appends an `inbox` cache instruction, so each node tells its open back
  offices, and an open panel reads its page again.
- In the plugin, `comments-state.js` holds the page open and its threads;
  `comments-panel.js` is a side panel; `comments.js` gives the mark beside each field,
  through the fork's `umbCromboloHooks.propertyMark`.

## From the command line

Each takes `--profile` and `--env`, and acts as the person signed in.

- `crombolo content comments <page> [--open] [--property] [--workspace]` lists threads;
  `--merged` lists those merges kept with the page, newest merge first, by `--limit` and
  `--offset`. An approver uses `--workspace` as anyone in it does.
- `crombolo content comment <page> --text … [--property] [--culture] [--mention] [--workspace]`
  starts one; `crombolo content comment --reply <thread> --text …` answers one.
- `crombolo content comment edit <comment>`, `resolve|reopen <thread>` and
  `delete <comment or thread>`.
- `crombolo inbox` lists mentions and replies with what else waits; `crombolo inbox read
  [<thread>]` marks them read; `crombolo inbox email [on|off]`.
