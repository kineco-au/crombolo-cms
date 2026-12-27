# 936 — A site's definitions are written in the same order every time

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** —

## Story

As someone whose types are kept in files, I want what a type is composed of to stay in the order I gave it, so that saving a type doesn't reorder its file, on either database.

## Context

`content_type_composition` holds which types a type is composed of, and no order, and is read without one. SQLite answers in the order they were saved. Postgres
answers in an order of its own, so a type saved as composed of B, then A is read back as A, B, and its file is written so. The file's order is part of the
definitions' hash, and is the order a form's fields are shown in.

Two more reads have ties their database settles: types allowed beneath with the same `sort_order`, and data types of the same name.

## Acceptance criteria

- [x] A type's compositions are read, exported and written to its file in the order they were saved in, in Main and in a workspace, on SQLite and Postgres.
- [x] Every other read that feeds the definitions' files or their hash has an order with no ties.
- [x] A hash an earlier release stored is still taken as the same.
- [x] Sites that upgrade have the order their files have. Docs and release notes.

## Implementation

- **Migration 180** (`AddCompositionOrder`) adds `content_type_composition.sort_order`, 0 by default. On SQLite it keeps the order the rows were read in (by `rowid`). On Postgres
  that order was never kept.
- **A save writes the order** and a read uses it, then the composition's id, so rows an earlier server leaves at 0 still have one order.
- **A sync gives Main's types the order of their files,** one with nothing else to apply included (`takeFileOrder`, beside `takeFileKeys`), and a workspace's
  copy that has none yet the same. The files are not changed, and the hash is taken over them as before.
- **Ties** between types allowed beneath with one place, and data types or types of one name, are settled by id.
- **A change of the order alone is a change.** `classifyTypeChange` counts what a type is composed of, so the version moves; Changes says the type is described differently.
  `mergeTypeModels` took Main's order always, so a workspace's own was lost at its publish where Main had changed the type too: the side that changed it has it now, for types allowed beneath
  too, and two different changes are a conflict.

**A site whose files are gone** is given them from its database, with the same hash, once the order is kept. Where it never was, and the files had another order than the ids, the
hash differs, so the export carries the definitions but leaves the site as it is, as before.

Tests: `tests/definition-order.test.ts` and `tests/type-file-merge.test.ts`, on SQLite and Postgres.
