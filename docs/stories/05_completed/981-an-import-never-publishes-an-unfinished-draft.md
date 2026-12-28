# 981 — An import never publishes an unfinished draft

**Epic:** K — Moving content · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want my unfinished draft to stay a draft when somebody imports a file, so that visitors don’t read it.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- `--publish` publishes every page the file has live, those it left alone or kept included (`packages/transfer/src/import.ts`). Publishing takes the draft that is here, so an edit the check reports as kept goes live.
- A file made with `--drafts` carries what is live beside a newer draft. An import with `--publish` and every replace write the draft and publish it: `node.live` is never read. `793` decided that such a page never goes live with the draft’s values.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] `--publish` publishes what the file has live and nothing else. A page here with a newer draft is left as it is live, its draft kept, and is named.
- [x] From a file made with `--drafts`, what was live at the source is live here and the draft is a draft, imported or as a replace.
- [x] A page the file has live and this site has only as the same draft is published, as now.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**The faults, shown first** (`tests/import-keeps-drafts.test.ts`, for pages and Library items, straight to Main and staged). With `--publish`, a field drafted here that the file lacks went live, and so did an edit
the import had kept. A staged import did the same where the file changed the page. From a `--drafts` file the draft went live, imported and as a replace, in one language as in several.

- **One place decides, for both ways** (`packages/transfer/src/go-live.ts`). A draft here is unfinished where it has something that is neither live here nor the file's, and the import doesn't replace it. Only the
  languages the file has live count. A page not live here that has more than the file is held back too: nobody said that part was ready.
- **The check plans it** (`NodePlan.draftStays`, `liveFirst`), so it names each before anything is written, and `publish` is now one of its options.
- **From a `--drafts` file** the import writes what was live, publishes it, then writes the draft over it. A second import finds it live already and leaves it.
- **Staged**, a page with an unfinished draft in Main is left out whole and named, as the workspace's publish would take the draft along. The import then never falls back to writing Main itself.
- A file of drafts from before 0.111.0 can't say which pages have a newer draft, and is published as before.

No migration, no new command.
