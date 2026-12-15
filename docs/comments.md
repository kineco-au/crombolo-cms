# Comments

Editors talk about a page beside it: a thread on the page, or on one of its properties,
answered, resolved and opened again (story 583). Comments are for the people who edit. The
site never renders them, the Delivery API never answers them, and no transfer, export,
pull or change carries them to another site.

## Where a thread lives

- **With the workspace it was written in.** Shared has a conversation of its own, and so has
  each workspace. A person's own unnamed workspace has none, since nobody else could read
  it: comments made while working there are Shared's.
- **In one language, on a property that has a value in each.** The panel lists every
  language's threads; the mark on a field counts those of the language shown.
- **Until its workspace ends.** A merge names each page with open threads
  (`open-comments:<page>`) and goes ahead once that is accepted, by name or by kind;
  `crombolo workspace merge --accept open-comments` does on the command line. The comments
  are deleted with the merged or discarded workspace.
- **Until its page is deleted for good.** In the recycle bin its comments wait with it, and
  nobody is told of them; restoring the page brings them back.
- A thread on a property its type has since lost stays listed, under the property's alias.

## Who may do what

Anyone with Content who may read the page, and who is in the workspace, can read its
comments, write, answer, resolve and reopen. An author edits and deletes their own; an
administrator deletes any. What a deleted user wrote stays, under the name they had. A whole thread can be deleted by the person who wrote all of it,
or an administrator. CI is refused: a comment is a person's.

Someone shown a workspace only to look at it is not in it, so has no part in its comments.

## Mentions and replies

Only someone who may open the page in that workspace can be mentioned. A mention, and a
reply in a thread someone wrote in, go to their Inbox (`workflows.md`, "In the backoffice"),
in *For you*, and count on its tab until read. Opening one switches to its workspace and
opens the page at the thread. Unfolding a thread, or answering it, reads it.

E-mails of the same are off until a person turns them on, in their profile under *Comments*
or with `crombolo inbox email on`. They go through the queue that page notifications use, so
several within a minute arrive as one, and one read or deleted first is not sent. The link
ends `?comments=<thread>`, which the back office follows as the Inbox does.

## How it is built

- `packages/data/src/repositories/page-comments.ts`: the tables of migration 124,
  `page_comment_thread`, `page_comment`, `page_comment_told` (who heard of a comment, why,
  and when they read it) and `page_comment_email`.
- `packages/server/src/page-comments.ts`: every rule above, for the back office, the remote
  protocol and the Inbox alike. `page-comments-routes.ts` is the one route table, at
  `<backoffice>/crombolo/api/comments` and in the protocol
  ([`remote-protocol.md`](remote-protocol.md), "Comments").
- Every change appends an `inbox` cache instruction, so each node tells its open back
  offices, and an open panel reads its page again.
- In the plugin, `comments-state.js` holds the page open and its threads;
  `comments-panel.js` is a side panel; `comments.js` gives the mark beside each field,
  through the fork's `umbCromboloHooks.propertyMark`.

## From the command line

Each takes `--profile` and `--env`, and acts as the person signed in.

- `crombolo content comments <page> [--open] [--property] [--workspace]` lists threads.
- `crombolo content comment <page> --text … [--property] [--culture] [--mention] [--workspace]`
  starts one; `crombolo content comment --reply <thread> --text …` answers one.
- `crombolo content comment edit <comment>`, `resolve|reopen <thread>` and
  `delete <comment or thread>`.
- `crombolo inbox` lists mentions and replies with what else waits; `crombolo inbox read
  [<thread>]` marks them read; `crombolo inbox email [on|off]`.
