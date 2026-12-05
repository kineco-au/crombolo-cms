# 505 — Workspaces, changes and bundles carry the new files

**Epic:** T — Types and templates · **Priority:** should · **Size:** L
**Depends on:** 496, 497, 498, 500, 502, 503, 504

## Story

As someone moving work between sites, I want workspaces, changes and bundles to carry
types, templates and content in their new form, so that everything that moved before
still moves.

## Context

Carriers name schema files by path and tell data from code by where a file sits: a change
or a bundle carrying a `.tsx` needs "Install code on this site" and one carrying schema
does not (stories 481 and 483, `changeFileProblem`, `codeFilesOf`). A type's file now
sits beside its template under `components/` (decided 2026-12-04), so "under
`components/`, so code" no longer tells them apart.

## What to build

- **Everything under `components/` is code** (decided 2026-12-04), a type's definition
  included. A change or a bundle carrying one needs "Install code on this site", as one
  carrying a template does. Today a change that only alters types does not.
- **A folder made, renamed or deleted and a type moved in a workspace** are the
  workspace's until merged (from 500, which leaves the tree read-only in a workspace).
- **Where the code is locked** (`CROMBOLO_CODE=locked`), a workspace's change to a type is
  refused as its change to a template is (377).
- **Every path that names a schema file moves:** a bundle's `carries`, a change's keys,
  the rules of 481 and 483, the site's list of files by hash (493), the schema store, a
  hosted site's checkout.
- **A page's template is no longer carried** by a bundle, a change or a site file. This is
  a bundle format change.
- **A merge whose result does not read is a conflict,** never a broken Shared. A
  line-by-line merge of two edits to one type can leave such a file.
- **A moved type** (500) travels as a move of both files.
- **Older bundles and changes are refused,** naming the last release that reads them. They
  are not converted.
- **The remote protocol and its conformance suite** follow.

## Found when planning (2026-12-05)

- **A site with its code locked takes code by an applied change today.** `CROMBOLO_CODE=locked`
  makes the back office's file stores read-only (`contentFilesLocked`), but a staged change
  is merged by the workspace merge, which writes files directly, and only Install code
  gates it. Types follow templates: nothing to decide.
- **A change compares a page's template today** (464's `@template` field, merged by key),
  though 498 stopped reading it. It goes, with the bundle's `template` on a node.
- **Story 392's `.toml` paths** are `schemaPathOf` in `schema-transfer.ts`: everything a
  change, a workspace copy or a bundle carries under `schema/` must end `.toml`. A data,
  media or member type in TypeScript, `schema.ts`, `languages.ts`, `domains.ts`, a user
  group, a webhook, a form or a workflow in TypeScript is carried by none of them.
- **A type's `.type.ts` under `components/` is carried already,** as a code file of the
  components area, and needs Install code already. What is missing is the workspace
  building its types from it: its type rows come from its schema copy alone.
- **Eight places refuse a TypeScript definition in a workspace "until 505":**
  `type-files.ts`, `adapters/schema-files.ts` (twice), `approvals-api.ts`, the forms route
  and the folder routes in `server.ts`, `adapters/workspace-languages.ts`, and the CLI's
  `hosted-schema.ts`.

## Decided when planning (2026-12-05)

- **A type in TypeScript merges as a type, written in place.** Both sides are read into
  models and merged as 474 merges a TOML type, Shared's the base; the result is written
  into Shared's file by 497's writer, so it always reads and Shared's comments stay. A
  contradiction is a conflict, as now. Not chosen: line by line then checked, or lines
  first falling back to the type.
- **Every other definition merges by line, then is read:** a data type, set-up, a form, a
  workflow. One that no longer reads is a conflict, never a broken Shared.
- **`components/` is code, `schema/` is data,** as decided 2026-12-04: a data type in
  `schema/data-types/*.type.ts` needs no Install code; `handlers/` is the site's code.

## Plan

1. **Carried paths:** `schemaPathOf` takes `.ts` where the loader reads one (the set-up
   files at the top, `user-groups/`, `webhooks/`, `forms/` and `workflows/` at any depth,
   `*.type.ts` in the type folders) and `.toml` as now; both forms of one item in a change
   is refused. `changeFileProblem`, the schema store, the site's list of files by hash
   (493) and a hosted site's checkout follow it.
2. **The workspace's definitions** are loaded from its schema copy with its components
   copy as `componentsDir`, so a `.type.ts` edited there is the workspace's type. Its
   editors write the workspace's copy: the eight refusals go, each editor writing through
   the workspace's file port as its TOML did.
3. **The merge:** a type's file, either form, through `mergeTypeFile` with a TypeScript
   branch that reads both sides with `readDefinition` and writes with `patchDefinition`;
   every other definition by `mergeText` and then read, a failure a `FileConflict`.
4. **Folders and moves** in a workspace are the workspace's: a move is the type's file and
   its template removed at one path and added at the other, in the change and the merge.
5. **Where code is locked,** a workspace's change to a type is refused as its change to a
   template is; a staged change with Install code still lands, as now.
6. **The format:** a change drops `@template`; a bundle drops a node's `template`; the
   bundle format version and the change version move, and an older one is refused naming
   the last release that reads it (the one before this epic ships).
7. **The remote protocol** (`docs/remote-protocol.md`) and its conformance suite follow:
   the paths a change may carry, the versions, and Install code for a type's file.
8. **Docs:** `docs/changes.md`, `docs/bundles.md`, `docs/workspaces.md`,
   `docs/remote-protocol.md`; the "until 505" lines in `forms.md`, `workflows.md`,
   `rendering.md` and `schema-as-code.md`; the release note.

## Not in this story

- Converting a site's files: `507`.
- Content files: carried compiled, as nodes, by `site build` already; nothing changes.

## Acceptance criteria

- [x] A type and its template made in a workspace merge, export as a change and apply on
      another site.
- [x] A change carrying only a type's definition needs "Install code", and is refused
      without it, saying so.
- [x] On a site with its code locked, a workspace cannot change a type.
- [x] On a site with its content locked (388), an applied change still brings types and
      templates.
- [x] Two workspaces editing one type merge where the edits do not touch, and conflict
      where the merged file would not read.
- [x] A bundle made before this is refused, with the release that reads it.
- [x] A bundle and a site file carry no page's template.
- [x] A type moved to a folder arrives on the other site moved, with its template.
- [x] The conformance suite passes against a site on the new format.
- [x] `docs/changes.md`, `docs/bundles.md` and `docs/remote-protocol.md` say what changed.

## Implemented

- `definition-tree.ts`: a workspace's or Shared's definitions laid out as the site has
  them, so TypeScript imports resolve; `mergeTypeDefinition` merges a type's three sides
  as a model (`mergeTypeModels`, shared with the TOML merge) and writes the result into
  Shared's file in place; `canonicalOf` describes a TypeScript change by its TOML
  equivalent, so the change items and losses are unchanged; `unreadable` turns a line
  merge that breaks a definition into a conflict.
- `workspace-schema.ts` builds a workspace's rows and plans its merge through the tree;
  a file moved between folders is described as one change. The version moves in
  `schema.ts` where the site has one.
- The type editor, the type tree (moves), languages, forms and workflows write a
  workspace's own copy; a folder is made there by moving a type into it. Where the code is
  locked, a type kept in `components/` is refused like its template.
- A change carries `schema/`'s TypeScript files and `components/` type files (code, so
  *Install code*); `--to` sends `schema/`'s and leaves components to a deploy.
- Bundle format 10 and change format 2 carry no page template; older ones are refused,
  naming 0.92. The demo bundle is rewritten to format 10. `missing-template` is gone.
- Tests: `tests/workspace-typescript.test.ts`; the workspace tests in
  `type-files.test.ts`, `type-tree.test.ts` and `setup-definitions.test.ts`; a two-site
  change in `change-transfer.test.ts` (refused without Install code, applied with it, the
  file's comments kept). A content-locked site's applied change is covered by 388's tests,
  types under `components/` being code; a moved type arrives as the removal and the add of
  its two files.
