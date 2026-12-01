# 473 — A merge names what Shared's definitions no longer fit

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M
**Depends on:** 439, 456, 457

## Story

As an editor merging a workspace that Shared has moved on from, I want the merge to tell me
what no longer fits Shared's types, properties, pages and blocks, before anything is written,
so that a merge neither fails with an error nor quietly loses or misplaces my work.

## Context

Tests written against each case found the merge trusting that Shared still holds what the
workspace was made against:

- **Definitions Shared's sync refuses** (a workspace type allows a child type Shared has
  since deleted; a type the workspace removes while pages of it exist): `FileMergeRefused` is
  thrown and caught by neither the merge run nor the route, so a merge and its rehearsal
  answer 500, "the schema has problems", naming none.
- **Values on a property Shared removed** are dropped without a word: the merge reads only
  Shared's current properties.
- **A page made under a parent Shared sent to the recycle bin** merges under the binned page.
- **Allowed children** are checked by create, move, copy and restore in the API, but not by
  a merge, nor by `crombolo content new`'s own copy of the rule.
- **A block whose element type Shared took out of a data type's allowed blocks** is merged
  in, and Shared then holds a value its own data type refuses.

## Decisions

- Values a workspace set on a property Shared removed are a **finding**, accepted by name
  before the merge; accepted, they are kept on the retired property, so restoring it brings
  them back. A workspace that changed that property's own definition meets a **conflict** on
  the type's file.
- Allowed children are **one rule everywhere** a person places a page: create, move, copy,
  restore, `content new` and a merge (`ContentTypeRepository.placementRefusal`). `site apply`
  and the system actor stay exempt, as `docs/architecture.md` says.

## Acceptance criteria

- [x] **Definitions** the merged set would fail are checked as a sync checks them in the
      plan, and each is a blocker by name: a rehearsal and a merge answer 409 and write
      nothing. A refusal that still reaches the sync is a 409, never a 500.
- [x] **A property Shared removed:** values the workspace changed on it are a finding
      (`value-on-removed-property`); accepted, the merge keeps them on the retired property.
- [x] **A page made under a binned parent** is a blocking finding, which accepting does not
      clear, in the preview and at merge.
- [x] **Allowed children:** a page the merge makes or moves is checked against Shared's
      definitions as the merge leaves them; a refusal is named and nothing merges.
      `crombolo content new` uses the shared rule.
- [x] **Blocks:** values the workspace changed are checked with the block rules a save uses
      (456); one Shared's data type no longer allows is a blocker.
- [x] **Tests** for each, and `docs/workspaces.md`, `docs/architecture.md`,
      `docs/data-model.md` and `docs/rendering.md` updated.

## Built

- **The plan** (`workspace-schema.ts`) checks the merged definitions as a sync checks them
  (`validateSchemaSet` on Shared's files with the merge's laid over them) and names each
  refusal; a type removed while items are made of it names them. A refusal that still
  reaches the sync (`FileMergeRefused`) is a 409 with the merge's plan, never a 500.
- **Findings** (`workspace-merge-run.ts`, `sharedNoLongerFits`):
  `value-on-removed-property`, accepted by name and kept on the retired property
  (`keepRetired`), and `parent-in-bin`, `blocking`, which accepting does not clear.
- **Allowed children:** `ContentTypeRepository.placementRefusal` is the one rule for
  create, move, copy, restore, `crombolo content new` and a merge, which checks each page
  it makes or moves against the definitions as it leaves them and is undone, named, on a
  refusal.
- **Blocks:** what the workspace changed is validated with the 456 rules as it is written;
  one Shared's data type no longer offers undoes the merge, named.
- **Tests** in `workspace-merge.test.ts`, `workspace-merge-api.test.ts`,
  `workspace-schema-api.test.ts` and `content-pages.test.ts`; docs in
  `docs/workspaces.md`, `docs/architecture.md`, `docs/data-model.md` and `docs/rendering.md`.
