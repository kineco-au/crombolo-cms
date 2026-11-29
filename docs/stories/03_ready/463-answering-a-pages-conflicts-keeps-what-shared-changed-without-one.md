# 463 — Answering a page's conflicts keeps what Shared changed without one

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** 439

## Story

As an editor settling a page's conflicts in a workspace, I want every change Shared made to the
page that did not conflict with mine to survive my merge, so that answering the conflicts never
quietly undoes someone else's work.

## Context

Found while building `462`. Answering a page's conflicts (`POST /{key}/conflicts`,
`DocumentRepository.rebaseWorkspacePage`) moves the workspace page's base up to Shared's head,
and drops the workspace's rows only for the fields answered `theirs`. Every other field keeps
the workspace's copy as it was when the workspace first wrote the page. So a field Shared
changed since that base without a conflict (the workspace never touched it), such as a rename
or another field's value, now reads as the workspace's own edit against the new base, and the
merge writes the old value back over Shared's.

Reproduced with two workspaces editing the same page: the first renames it and merges; the
second, which changed another field and conflicts on a third, answers its conflict and merges,
and the page's name goes back.

## Decisions (2026-11-29)

- **A rebase takes Shared's value for every field the workspace did not change from its old
  base**, as `update` does for a file: only the workspace's own edits, and the answers, stay
  the workspace's. Answering `mine` keeps the workspace's value for that field alone.

## Acceptance criteria

- [ ] A field Shared changed since the workspace's base, which the workspace did not change, is
      Shared's after the page's conflicts are answered, and after the workspace merges.
- [ ] The page's name and template follow the same rule as its fields.
- [ ] A field answered `mine` keeps the workspace's value; one answered `theirs` takes Shared's;
      a field only the workspace changed keeps the workspace's.
- [ ] Tests on both dialects reproducing the two-workspace case; the release notes' Fixes.

## Plan

1. **`rebaseWorkspacePage`** (`packages/data/src/repositories/documents.ts`): before moving the
   base, compare each field (and the name and template) of the workspace's copy with the old
   base; where they are equal, the workspace did not change it: drop its rows, so it reads
   Shared's, as a `theirs` answer does.
2. **Tests** (`tests/workspace-merge.test.ts` or beside story 439's): the two-workspace case,
   each answer, both dialects.
3. **Docs:** `workspaces.md` (what answering a page's conflicts keeps), release notes.
