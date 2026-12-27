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

- [ ] A type's compositions are read, exported and written to its file in the order they were saved in, in Main and in a workspace, on SQLite and Postgres.
- [ ] Every other read that feeds the definitions' files or their hash has an order with no ties.
- [ ] A hash an earlier release stored is still taken as the same.
- [ ] Sites that upgrade have the order their files have. Docs and release notes.

## To decide

Whether the order is kept in a column of its own, which needs a migration.
