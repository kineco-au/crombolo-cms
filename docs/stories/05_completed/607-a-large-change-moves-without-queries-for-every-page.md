# 607 — A large change moves without queries for every page

**Epic:** I — Hardening · **Priority:** must · **Size:** L
**Depends on:** 381, 492

## Story

As someone moving an imported site's change to another site, I want it exported, staged,
previewed and merged in seconds however many pages it has, so that no request is cut off before it
answers.

## Context

`exportChange` (`packages/server/src/change-transfer.ts`) reads each page on its own: its state
before and after, the change that last touched it, whether a workflow covers it (once for
publishing and once for unpublishing), and its markers. Each file's versions are read one at a
time too.

Measured on 0.101.0, exporting a `replace` change of an imported 437-page shop, about 75 KB
packed:

| Change | Pages | Queries | On SQLite, in one process |
|---|---|---|---|
| The first import | 437 | 9,692 | 0.25 s |
| The same site imported again | 436 | 16,729 | 0.40 s |

The most repeated are the node by key (2,222 and 3,514), the type's ancestry (1,314 and 2,616),
the language list (876 and 1,744) and the version's text (438 and 872). The last three answer
the same for many pages.

Against Postgres on another machine the same export took 20 to 47 s. Nothing is sent
until it is done, so a server on Bun's default idle limit (10 s) closes the connection first.

**The export is the lightest of the four.** Counted on 2026-12-16 on SQLite, with 10 and 40 simple
pages, every job grows in step with its pages:

| Job | Queries a page, at 40 pages |
|---|---|
| Export of a change that made the pages / edited them | 29 / 45 |
| Export of an open workspace | 35 |
| Staging, made / edited | 86 / 101 |
| Merge preview | 85 |
| Merge, after staging both changes | 228 |

Split for the change that made them: staging is 75 reads and 11 writes a page, its merge 197 and
31. At the time per query the export above took, the 437-page shop would stage in 1 to 2 minutes
and merge in 3 to 5; those are estimates, not measurements. The merge holds the content tree's
lock throughout.

**The cut-off is confirmed:** with Bun's default limit a 14 s answer was dropped, and arrived when
`server.timeout(request, 0)` was called for it.

## Decisions (2026-12-16)

| Question | Decision |
|---|---|
| What is sped up | Export, staging, the merge preview and the merge |
| The idle limit | Raised for those requests alone, to 30 seconds. It is an upper limit, not a target: a job is meant to finish well inside it |
| Reads | In batches, in all four |
| Writes | The merge's, where they are the same for every page. Each page's own content is still saved by the existing code, a page at a time |
| Release | 0.101.1, with 606 |

## Plan

1. **A test that counts.** A helper in `tests/support` counts the queries a job makes, by statement
   and as reads and writes, on both dialects. Each job is counted at two sizes before anything is
   changed.
2. **Pages read in sets** (`documents.ts`): many pages by key, or many versions by ID, in chunks,
   through the same mapping a single read uses, in Shared and in a workspace. Types with their
   ancestry, and languages, are read once for the set.
3. **Export** (`change-transfer.ts`): states before and after, the change that last touched each
   page, the changes that made what it refers to, markers, what a workflow covers, and the files'
   versions, each read for all the pages at once. `exportWorkspace` and `exportSince` too.
4. **Staging:** the pages here and in the workspace are read ahead. What the job itself changes is
   read again, not taken from the set: a type it builds, a page an earlier step made or moved.
5. **Preview and merge** (`workspace-merge-run.ts`): the plan is made from sets. In the merge,
   clearing the workspace's copies and the audit, event and search queue entries become a statement
   per chunk, in the same transaction and order as now.
6. **The limit:** `serveOptions.fetch` calls `bunServer.timeout(request, 30)` for the four jobs, on
   the remote API, the management API and the back office's merge and preview. No other request
   changes.
7. **Cut off all the same:** the docs say what a caller finds, since a staging or merge may go on
   after its connection closes. The command that started it says it may still be running, and how to
   see whether it finished, rather than that it failed.
8. **Docs:** `docs/changes.md`, `docs/remote-protocol.md`, `docs/operations.md` (a proxy's own limit
   still applies), release notes.

**No new command:** exporting, staging, previewing and merging have theirs.

**Left out:** saving each page's content in sets, and running these as background jobs.

## Acceptance criteria

- [x] The queries an export or a preview makes do not grow with its pages, except by batches of
      them. A test counts each at two sizes.
- [x] Staging and the merge read in batches too: what still grows with each page is saving its
      content. A test holds the count for each extra page to a limit set from the first build.
- [x] The merge's clearing of workspace copies, and its audit, event and search entries, are
      written in batches, and the entries are the same as before, in the same order.
- [x] The bundle is the same, byte for byte in `change.json`, as before for a merge, an edit, a
      bundle and a replace.
- [x] Staging and merging leave the same pages, versions, conflicts and findings as before, a type
      made by the same job included.
- [x] A failure part-way through a merge still leaves Shared as it was.
- [x] `GET changes/{id}/bundle`, `GET workspaces/{key}/change`, staging a change, the merge preview
      and the merge may go 30 seconds without sending anything. Every other request keeps the
      limit it had.
- [x] The four are timed on a site of 400 or more pages, on Postgres with a delay added to each
      query, and the figures before and after are recorded here.
- [x] Tests run on SQLite and Postgres.

## As built

**What the jobs cost now.** Queries for each further page, the job's own alone:
not the search indexing and webhooks a merge leaves to run after it, or a node's polling.
`tests/large-change.test.ts` holds each job to a limit, 0 for the export and the preview:

| Job | Before | Now |
|---|---|---|
| Export, of a change or an open workspace | 29 to 53 | 0 |
| Merge preview | 85 | 0 |
| Staging, pages made | 86 | 15 |
| Staging, pages edited | 101 | 19 |
| Merge, pages made | 229 | 16 |
| Merge, pages edited | 2,029 at 30 pages | 17 |

**The table above understated the merge.** Merging edits grew with the square of the pages: each
page saved in Shared planned the whole merge of every open workspace holding it, the one being
merged included, to look for conflicts. Those workspaces are now asked once, after the pages are
written, about those pages alone, and the one being merged is not asked.

**Timed** on Postgres with 2 ms added to every query (about 3.2 ms each in all, at the slow end of
what the export above took):

| Job | 437 pages, before | 437 pages, now | 40 pages, before | 40 pages, now |
|---|---|---|---|---|
| Export | 38.4 s | 0.3 s | 3.1 s | 0.2 s |
| Staging, pages made | 122.5 s | 22.5 s | 11.7 s | 2.4 s |
| Staging, pages edited | not run | 23.7 s | 13.2 s | 2.7 s |
| Preview | 100.2 s | 0.5 s | 11.4 s | 0.5 s |
| Merge, pages made | failed at 157.7 s | 17.4 s | 29.9 s | 2.6 s |
| Merge, pages edited | not run | 15.9 s | failed at 65.8 s | 2.6 s |

Both failures were Postgres ending a transaction left idle too long. Staging is the slowest of the
four now, and what is left is saving each page. These pages have one value each: 437 pages of 10
values took 41.9 s to stage, over the 30 seconds. Story 615 saves them in sets, in 1.7 s.

**Where it differs from the plan:**

- Staging saves and publishes each page in one transaction, where it was two. A publish refused
  still leaves the page a draft, with a conflict naming it.
- The merge also works out once, at its end, whether each page is edited, the files it names, and
  the word to the other nodes.
- A workspace's conflict notice (`WorkspaceConflicted`) comes after all the merge's page events,
  where it came after the page it was about. The rest are in the order they were.
- A save or a publish whose answer nobody uses no longer reads the page back.

**Checked against the code before it:** the same two sites, with changes making, editing, moving,
binning and restoring pages, gave the same bundles, plans and rows in every table, apart from row
numbers in the search index and the order of the conflict notices. The exports
of a direct edit, edits since a date, an applied bundle and a replace were the same too.
