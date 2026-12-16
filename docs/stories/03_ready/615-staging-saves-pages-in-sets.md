# 615 — Staging saves pages in sets

**Epic:** I — Hardening · **Priority:** should · **Size:** L
**Depends on:** 607

## Story

As someone moving a large change to another site, I want its pages saved together when it is
staged, so that a site of real pages is staged well inside the 30 seconds a request may take.

## Context

Story 607 read a change's pages in sets and left each page's content to be saved a page at a time.
That saving is now most of what staging costs. A new page with one value is 15 queries, sent one
after another:

| Queries | What they do |
|---|---|
| 2 | Ask whether this node may write (`assertNodeMayWrite`) |
| 1 | Find the page's place among its siblings |
| 2 | Make its `node` row, then give it its path |
| 3 | Make its `content`, `document` and `workspace_document` rows |
| 3 | Record the version (2) and its value |
| 1 | Read the values back for the publish |
| 3 | Record the publish: a version (2) and the workspace's row |

On Postgres with 2 ms added to each query, about 3.2 ms each in all, 437 such pages took 22.5 s.

**607's figures are for pages with one value.** `#appendValues` (`documents.ts`) saves each value
with a query of its own, so a page with 10 values is about 24 queries. At the same delay 437 of
them would take about 34 s, over the limit. That is worked out from the code, not timed, and 607's
"about 550 pages" holds only for the simplest pages. A page in several languages costs more again:
`#writeWorkspaceCultures` sends three queries for each language.

The merge saves through the same repository, at 16 or 17 queries a page with one value.

## Plan

1. **Time real pages first.** 400 or more pages with 10 values each, some in two languages, on
   Postgres with the same 2 ms delay: staging and merge, made and edited. `tests/large-change.test.ts`
   counts pages of one value and of 10.
2. **A page's values in one statement.** `#appendValues` works out every row, then inserts them
   together, and marks the ones they supersede together. Every save gains, not staging alone. The
   rows for a page's languages go the same way.
3. **New pages in sets.** Staging makes new pages in chunks of about 100: their nodes, paths,
   content, versions, values and publishes, each a statement or two per chunk, in one transaction.
   - Parents are made before their children, so a chunk holds pages whose parents are already made.
   - The order among siblings is worked out for the chunk, and is what it would have been a page
     at a time.
   - The check that this node may write is made in each chunk's transaction.
   - When a chunk fails it is undone, and its pages are staged one at a time by the existing code.
     So a conflict still names the one page and the step that failed, and the rest are staged.
4. **Time it again,** and record before and after here. Correct the limit 607 gives for very large
   sites wherever the docs repeat it.

**No new command:** staging has its own.

**Left out:** edited, moved and deleted pages, which stay a page at a time (19 queries for an edit
with one value) and gain from step 2 alone; the merge's saving in sets; staging as a background job.
If step 4 shows edits or the merge still near the limit, that is a story of its own.

## Acceptance criteria

- [ ] The queries to save a page do not grow with how many values it has, in Shared or in a
      workspace. A test counts pages of one value and of 10.
- [ ] The queries to stage new pages grow by the chunk, not by the page. A test counts two sizes.
- [ ] Staging leaves the same pages, order, versions, values, publishes and conflicts as before, in
      one language and in several, checked against the code before it.
- [ ] A page that cannot be made or published is a conflict naming it and the step, as now, and the
      other pages of its chunk are staged.
- [ ] Writes paused, or a node behind its database, still refuse each chunk.
- [ ] 400 or more pages of 10 values each are staged in under 10 seconds on Postgres with 2 ms
      added to each query. The figures before and after are recorded here, for the merge too.
- [ ] Tests run on SQLite and Postgres.
