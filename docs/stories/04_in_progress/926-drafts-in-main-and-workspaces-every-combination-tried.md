# 926 — Drafts in Main and workspaces, every combination tried

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** —

## Story

As someone whose page has a draft in Main, I want whatever is done to it in a workspace to leave the draft alone until I am asked,
so that nothing unfinished goes live and nothing I wrote is lost.

## Context

Asked for by the maintainer, 2026-12-27: whether enough tests cover how draft pages in Main and workspaces interact. They don't. `892` tries every
operation, but each of Main's pages and Library items in it is published and has no draft. What there is (`817`, `workspace-published-whole`,
`workspace-shared-every-language`, `workspace-merge`, `workspace-preview`, `change-undo`) covers a publish that would take a draft along and a page
followed or previewed, mostly for an edit of the page itself.

What should happen is [What goes live](../../workspaces.md#what-goes-live-story-793).

Left to others: a page restored from the recycle bin live per language (`919`), values that follow a field (`922`), deletions under a workflow (`925`).

## Acceptance criteria

- [ ] Every operation of `892`'s on a page or Library item of Main's, left alone and changed in the workspace, is tried with that item live with no draft,
      never published, live with a newer draft of its name and value, and taken down with a draft: through the Management API and, where it has one, `crombolo`.
- [ ] In each, Main's draft and what visitors see are unchanged until the publish and are then what *What goes live* says. The draft is never published
      unasked nor lost unsaid, and another workspace sees none of it.
- [ ] The draft is saved before the workspace opened, after it, after the page was changed there, after the publish was looked at, and after an approval.
- [ ] By language: a draft in the language the workspace changes, in another, in a shared field and in a language never published, on a page that varied from
      the start and on one whose field started to vary.
- [ ] By hand, each with a draft: copying, moving, sorting, binning and restoring the page and one above it; a rollback; a field removed, renamed or made to
      vary; a template only the draft uses; Update from Main; a conflict answered each way; undo; discarding, copying, exporting and pushing the workspace;
      a page only a draft links to, in *Used by* and when deleting.
- [ ] The tests are committed failing, and each fault found is fixed here or is listed as a story of its own.
- [ ] Docs, release notes, and the new tests on SQLite and Postgres.
