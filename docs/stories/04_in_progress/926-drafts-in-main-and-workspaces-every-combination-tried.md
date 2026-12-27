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

- [x] Every operation of `892`'s on a page or Library item of Main's, left alone and changed in the workspace, is tried with that item live with no draft,
      never published, live with a newer draft of its name and value, and taken down with a draft: through the Management API and, where it has one, `crombolo`.
- [x] In each, Main's draft and what visitors see are unchanged until the publish and are then what *What goes live* says. The draft is never published
      unasked nor lost unsaid, and another workspace sees none of it.
- [x] The draft is saved before the workspace opened, after it, after the page was changed there, after the publish was looked at, and after an approval.
- [x] By language: a draft in the language the workspace changes, in another, in a shared field and in a language never published, on a page that varied from
      the start and on one whose field started to vary.
- [x] By hand, each with a draft: copying, moving, sorting, binning and restoring the page and one above it; a rollback; a field removed, renamed or made to
      vary; a template only the draft uses; Update from Main; a conflict answered each way; undo; discarding, copying, exporting and pushing the workspace;
      a page only a draft links to, in *Used by* and when deleting.
- [x] The tests are committed failing, and each fault found is fixed here or is listed as a story of its own.
- [x] Docs, release notes, and the new tests on SQLite and Postgres.

## Implementation

**The sweep.** `WITH_A_DRAFT` in `tests/support/workspace-operations.ts` is how else Main's item can stand. `publish()` there holds every publish to
*What goes live*, for each page and Library item in Main, not only the one tried. `tests/workspace-operations-drafts.test.ts` runs the tries in
those states and `workspace-operations-drafts-cli.test.ts` updates, moves, copies and deletes through `crombolo`, in a folder and hosted. A page can't be
live beneath one that isn't, so below another *taken down* is tried as *never published*. A new site is made for every eight tries, as every look reads
a whole kind. The sweep found no fault.

**By hand,** in `tests/workspace-main-drafts.test.ts`, `-languages` and `-approval`, and one in `linked-workspaces.test.ts`. Three faults, each fixed:

- **Undoing a deletion published the draft.** A change kept a deleted item's draft alone. It keeps what was live beside it (`asRemoved`), and the undo
  publishes that and saves the draft after. In a workspace the draft is listed as not back.
- **A deletion for good took newer drafts unsaid,** the item's or those below. It says so, and an agreement names them (`draftsLost`).
- **A copied change put back the whole page.** A copy takes what the first workspace changed over Main's as it is now (`withMains`), and a field both
  changed is still in conflict in the second (`compareWith`).

**Choices taken** where nothing said what should happen:

- A deletion undone from a change recorded before this comes back as a draft, not live: what was live wasn't kept.
- Only a newer draft of something live is said to go with a deletion. Something never published is counted as an item, as before.
- A draft saved after a full approval stops a publish kept for later, whoever accepts it, until it is approved again (story `787`'s rule, left as it was).
- A workspace exported to a site it isn't linked to carries Main's draft of a page it changed, as its publish here would (story `793`'s rule, left
  as it was). A linked one doesn't.
- A field that starts to vary while a workspace has changed it gives the site's every language the workspace's text, by the rule in
  `docs/data-model.md`, *When a type changes*. A language the page isn't in stays not live.

**Left out.** A Library item deleted straight in Main isn't in the list of changes, so has no undo, with a draft or without. Undoing a permanent deletion
brings back the item and not what was below it, as before.
