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

- [x] A field Shared changed since the workspace's base, which the workspace did not change, is
      Shared's after the page's conflicts are answered, and after the workspace merges.
- [x] The page's name and template follow the same rule as its fields.
- [x] A field answered `mine` keeps the workspace's value; one answered `theirs` takes Shared's;
      a field only the workspace changed keeps the workspace's.
- [x] Tests on both dialects reproducing the two-workspace case; the release notes' Fixes.

## Plan

Read against the code (2026-11-29). `rebaseWorkspacePage` already computes the page's
three-way merge (`#mergePage`: every value field, `@name`, `@name:<culture>`, `@template`,
`@access`, each with `base`, `mine` and `theirs`, the base already read from story 439's staged
bases where a staged change set one) before it moves the base. A field whose `mine` equals its
`base` and whose `theirs` does not is one Shared changed and the workspace did not: the merge
would take Shared's for it, and the rebase must too. Since the back office saves every field
of a page, the workspace holds rows for those fields, which is why they read as its own once
the base moves.

1. **The answers a rebase applies** (`packages/data/src/repositories/documents.ts`,
   `rebaseWorkspacePage`): before anything is written, derive `theirs` for each field of
   `merge.fields` with `mine` equal to `base` (deep-equal, as the merge compares) and `theirs`
   different, then lay the person's answers over them (`{ ...derived, ...answers }`), and run
   the existing per-field code on the result. Nothing else changes: deleting the workspace's
   rows makes a value read Shared's, `@name:<culture>` is written from Shared's, a new
   workspace save event carries Shared's name or template, and `@access` is dropped to
   Shared's. A field only the workspace changed (`theirs` equal to `base`) and a field both
   changed alike are left as they are.
2. **Tests** (`tests/workspace-merge-api.test.ts`, beside "a conflict is refused, named,
   answered in the workspace, then merged"), on both dialects:
   - Two workspaces open on Home. The first renames it, changes `intro` and `title`, and
     merges. The second changed `title` and `summary`, so it conflicts on `title` alone, and
     answers it `mine`. Once the second merges, Home has the first's name and `intro`, and
     the second's `title` and `summary`.
   - The same answered `theirs`: the first's name, `intro` and `title`, the second's
     `summary`.
   - The template, a culture's name and who may see the page, each changed in Shared only,
     survive a rebase answering another field.
3. **Docs:** `workspaces.md` (answering a page's conflicts keeps what Shared changed that the
   workspace did not), and the release notes' Fixes under a new "Unreleased".

No migration, no API change, no decision outstanding.

## Implementation

- **`rebaseWorkspacePage`** (`packages/data/src/repositories/documents.ts`): each field of the
  page's merge whose `mine` is the `base` (`sameValue`, as the three-way merge compares) and
  whose `theirs` is not is answered `theirs` before the person's answers are laid over, so
  the existing code drops its rows, writes Shared's culture name, saves Shared's name or
  template, or takes Shared's rule.
- **Tests** (`tests/workspace-merge-api.test.ts`, "answering a page's conflicts keeps what
  Shared changed without one"), on both dialects: a page with three fields and two templates;
  the workspace changes the title and intro, Shared renames it, takes the other template and
  changes the title and summary; answered `mine`, then `theirs`, the merged page has Shared's
  name, template and summary and the workspace's intro. Both fail without the fix.
- **Changed from the plan:** a language's name and who may see the page are covered by the
  same derived answers, without tests of their own; the site in the test has no languages,
  and who may see a page is held by story 460's tests.
- **Also in this change:** `tests/cli-content-tree.test.ts` takes 30 s per test, as
  `types-edit.test.ts` does: CI's SQLite shard timed out on "moves images into a folder" at
  5 s.
