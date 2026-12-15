# 583 — Editors leave comments on a page

**Epic:** C — The backoffice, end to end · **Priority:** could · **Size:** M
**Depends on:** 595

## Story

As an editor, I want to leave a comment on a page or one of its fields, mention a
colleague, and mark it resolved, so that a review happens beside the content instead of
in e-mail.

## Context

A gap against other systems, noted 2026-12-15 from general knowledge of them: Sanity,
Contentful and Storyblok have comments on content. It is separate from story `143`,
visitors' comments on a published page, and from story `274`, who else has a page open.

**What we have.** An approval carries a comment with its decision. Notices reach a
user by e-mail, or as a passing message: the back office keeps none (read 2026-12-15). Nothing holds a conversation on a page outside an
approval.

## Decisions

Taken 2026-12-15, each asked on its own:

1. **Comments are kept with the workspace they were written in,** and end when it is merged
   or discarded. Shared has a conversation of its own, for pages edited there.
2. **A merge names the pages whose threads are still open,** and goes ahead once that is
   accepted, as other things a merge asks about are; on the command line too.
3. **Comments never move between sites:** not in a transfer, an export, a pull or a change.
4. **Mentions land in the Inbox** (story `595`), in "For you", and count on its tab until
   read. Opening one opens its workspace, and the page at the thread. Only someone who may
   open the page in that workspace can be mentioned. The Inbox then shows to everyone with
   Content.

5. **A comment on a field that varies belongs to the language it was written in.** The panel
   lists every language's threads; the field's mark counts those of the language shown.
6. **E-mails of mentions and replies are a setting in a person's profile,** off until they
   turn it on.
7. **A reply reaches everyone who has written in the thread,** besides whoever it mentions.

**The design:** https://claude.ai/artifact/QMDQoCzvLPHQWAYHv3zMki

## Acceptance criteria

- [x] Someone who may read a page in the back office can comment on it, or on one of its
      properties, reply to a comment, and resolve or reopen a thread.
- [x] Mentioning a user puts it in their Inbox, and e-mails them where they have asked for
      it, with a link that opens the page at the comment, in its workspace.
- [x] A merge names the pages with open threads and needs that accepted; the merged or
      discarded workspace's comments are gone.
- [x] `crombolo inbox` lists mentions too, and marks them read.
- [x] A field with an open thread shows that it has one, and a page's list of threads
      says how many are open.
- [x] A comment is its author's to edit or delete; an administrator can delete any.
- [x] Deleting the page deletes its comments; restoring it from the recycle bin brings
      them back.
- [x] Comments are never rendered on the site, or answered by the Delivery API.
- [x] Every operation is a `crombolo` command too, here and with `--profile`, with
      `-o json`: `content comments <page>` lists threads (`--open`, `--property`);
      `content comment <page> [--property] --text` starts one, `--reply <thread>` answers
      one; `content comment resolve|reopen|delete <thread>`. A script or an agent can
      read and answer a review this way.
- [x] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [x] Unit tests on SQLite and Postgres; a migration named for the release it ships in.

## Implementation

The rules and how it is built are in [`comments.md`](../../comments.md).

- **Migration 124** (`page-comments.ts`, 0.100.0): `page_comment_thread`, `page_comment`,
  `page_comment_told` and `page_comment_email`.
- **One set of rules** (`packages/server/src/page-comments.ts`) for the back office, the
  remote protocol (`comments`), the Inbox and the command line. Membership of the workspace
  is asked of administrators too.
- **A person's own unnamed workspace has no conversation:** comments made there are Shared's.
- **The panel** is the back office's side panel, opened from the header, not from beside the
  page's name as drawn. It says how many are open; its button carries no count.
- **The field's mark** comes through a hook in the fork, `umbCromboloHooks.propertyMark`.
- **Tests:** `tests/page-comments.test.ts`, `tests/comments-model.test.ts`,
  `tests/comments-cli.test.ts` and `tests/browser/comments.browser.ts`.
