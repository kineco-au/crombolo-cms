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

- [ ] A test shows each fault first, committed failing.
- [ ] `--publish` publishes what the file has live and nothing else. A page here with a newer draft is left as it is live, its draft kept, and is named.
- [ ] From a file made with `--drafts`, what was live at the source is live here and the draft is a draft, imported or as a replace.
- [ ] A page the file has live and this site has only as the same draft is published, as now.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
