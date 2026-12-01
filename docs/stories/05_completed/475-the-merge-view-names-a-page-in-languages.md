# 475 — The merge view names a page in languages

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** 470

## Story

As an editor merging a workspace on a site in more than one language, I want each page
the merge lists named by its name, so that I can tell what I am about to merge.

## Context

Story 470 gave a page in languages a name field per language in a merge (`@name:<iso>`),
in place of the one `@name` field. The merge plan named each page from `@name` alone
(`nameOf` in `workspace-merge.ts`), so since 0.88.0 every page of a site in languages is
listed by its key: in the back office's merge view, the conflict and finding messages,
and the command line's preview.

## Acceptance criteria

- [x] A page in languages is named in the plan by its name in the site's first language
      (the languages in the order they were added), or the next that has one.
- [x] A page with one name is named as before.
- [x] A test in `workspace-merge.test.ts` names a page in two languages.

## Built

- **`nameOf`** (`workspace-merge.ts`) takes `@name`, or the first `@name:<iso>` with a name;
  the merge's per-language fields are read in the order the languages were added
  (`DocumentRepository`, `orderBy('l.id')`), so it is the site's first language.
- **Test:** `workspace-merge.test.ts`, a page renamed in one of two languages is named by
  its new name in the plan.
