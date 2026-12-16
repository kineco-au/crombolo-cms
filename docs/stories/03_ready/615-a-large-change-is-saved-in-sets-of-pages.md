# 615 — A large change is saved in sets of pages

**Epic:** I — Hardening · **Priority:** should · **Size:** L
**Depends on:** 607

## Story

As someone moving a large change to another site, I want its pages saved together when it is
staged and merged, so that a site of real pages moves well inside the 30 seconds a request may
take.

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

Staging an edit is 19 queries a page with one value, and the merge 16 or 17: it saves through the
same repository. 437 pages took 23.7 s to stage as edits, and 15.9 to 17.4 s to merge.

## Decisions (2026-12-16)

| Question | Decision |
|---|---|
| What is saved in sets | New pages, edited pages and the merge |
| How it is built | One story, in four stages, each timed, tested on both databases and committed before the next. A release may follow any finished stage |
| Whether to stop after the first stage | No: pages of one value already take about 22 s to stage, so it cannot reach the target alone |
| Target | Under 10 seconds for staging new pages, staging edits, and each merge |

## Plan

**Stage 1: measure, then a page's values in one statement**

1. Time 400 or more pages of 10 values each, some in two languages, on Postgres with the same 2 ms
   delay: staging and merge, made and edited. `tests/large-change.test.ts` counts pages of one
   value and of 10.
2. `#appendValues` and `#appendRows` (`documents.ts`) work out every row, mark the ones they
   supersede together, then insert together. A page's languages go the same way. Every save gains.

**Stage 2: new pages staged in sets**

3. Up to 100 pages in a transaction: their nodes, paths, content, versions, values and publishes,
   each a statement or two. Large inserts are split to fit SQLite's limit on bound values.
   - The check that this node may write is made once in each set's transaction.
   - A set never holds a page and its parent, so a deep tree takes at least a set for each level.
   - Two pages of a set at the same address are still a conflict.
   - The order among siblings is settled once for each parent.
4. A set that fails is undone, and its pages are staged one at a time by the existing code, so a
   conflict still names the one page and the step that failed, and the rest are staged.

**Stage 3: edited pages staged in sets**

5. Each page is still compared field by field with what the site has, from what was read ahead.
   Only the writes that decides on are grouped, and a set that fails is dealt with as in 4.
6. Moves, deletes and restores stay one at a time and end the set before them, so the order of what
   is done holds.

**Stage 4: the merge**

7. `workspace-merge-run.ts` keeps its one transaction, so a failure still undoes all of it. What is
   refused is worked out page by page, then saves and publishes are written in sets. Pages taken
   down stay one at a time.
8. Its events, audit and search entries are the same as before, in the same order.

**To finish:** record the figures before and after here, correct the limit 607 gives for very large
sites, update `docs/changes.md` and the release notes.

**To watch:** a set holds the content tree's lock for its whole transaction, where one page does
now, so other editors' saves wait longer. It is timed, and sets are made smaller if it passes about
half a second.

**No new command:** staging and merging have theirs.

**Left out:** moving, deleting, restoring and taking down pages in sets; staging or merging as a
background job.

## Acceptance criteria

- [ ] The queries to save a page do not grow with how many values it has, in Shared or in a
      workspace. A test counts pages of one value and of 10.
- [ ] The queries to stage new pages, to stage edited ones and to merge either grow by the set, not
      by the page. A test counts each at two sizes.
- [ ] Staging leaves the same pages, order, versions, values, publishes and conflicts as before, in
      one language and in several, checked against the code before it.
- [ ] A page that cannot be made, changed or published is a conflict naming it and the step, as now,
      and the other pages of its set are staged.
- [ ] What a publish needs (mandatory properties and languages, a published parent) is asked of
      each page of a set as it is of one alone.
- [ ] The merge leaves the same pages, refusals, events, audit and search entries as before, the
      entries in the same order, and a failure part-way still leaves Shared as it was.
- [ ] Writes paused, or a node behind its database, still refuse each set.
- [ ] 400 or more pages of 10 values each are staged as new, staged as edits, and merged in under 10
      seconds each, on Postgres with 2 ms added to each query. The figures before and after are
      recorded here, with how long a set holds the tree's lock.
- [ ] Tests run on SQLite and Postgres.
