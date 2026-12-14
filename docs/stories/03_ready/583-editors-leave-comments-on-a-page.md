# 583 — Editors leave comments on a page

**Epic:** C — The backoffice, end to end · **Priority:** could · **Size:** M
**Depends on:** —

## Story

As an editor, I want to leave a comment on a page or one of its fields, mention a
colleague, and mark it resolved, so that a review happens beside the content instead of
in e-mail.

## Context

A gap against other systems, noted 2026-12-15 from general knowledge of them: Sanity,
Contentful and Storyblok have comments on content. It is separate from story `143`,
visitors' comments on a published page, and from story `274`, who else has a page open.

**What we have.** An approval carries a comment with its decision. Notifications reach a
user in the back office and by e-mail. Nothing holds a conversation on a page outside an
approval.

## Decisions

Open, to be asked one at a time before building:

1. **Where comments are kept.** With the page in Shared, or with the workspace a change is
   made in, so a workspace's review travels with it and ends at its merge.
2. **Whether they move.** Left out of content transfer, exports and pulls, as audit
   entries are, or carried.

## Acceptance criteria

- [ ] Someone who may read a page in the back office can comment on it, or on one of its
      properties, reply to a comment, and resolve or reopen a thread.
- [ ] Mentioning a user notifies them, in the back office and by e-mail where they have
      asked for it, with a link that opens the page at the comment.
- [ ] A field with an open thread shows that it has one, and a page's list of threads
      says how many are open.
- [ ] A comment is its author's to edit or delete; an administrator can delete any.
- [ ] Deleting the page deletes its comments; restoring it from the recycle bin brings
      them back.
- [ ] Comments are never rendered on the site, or answered by the Delivery API.
- [ ] Every operation is a `crombolo` command too, here and with `--profile`, with
      `-o json`: `content comments <page>` lists threads (`--open`, `--property`);
      `content comment <page> [--property] --text` starts one, `--reply <thread>` answers
      one; `content comment resolve|reopen|delete <thread>`. A script or an agent can
      read and answer a review this way.
- [ ] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [ ] Unit tests on SQLite and Postgres; a migration named for the release it ships in.
