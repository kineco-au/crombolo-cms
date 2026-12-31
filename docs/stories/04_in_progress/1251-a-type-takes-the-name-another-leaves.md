# 1251 — A type takes the name another leaves in the same publish

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1242

## Story

As someone who works on a site’s types in a workspace, I want to rename one and give its old name to another, so that I can publish what the workspace shows me.

## Context

Found 2026-12-31 by the tests of `1242`. The workspace takes each step, and its publish then stops with a server error, `UNIQUE constraint failed: content_type.alias`. A sync saves the types one after another, and an alias is one type’s at a time in Main. So a type saved before the one that is letting its name go finds it taken. Which are saved first is by chance, so some publishes pass.

## Plan

1. Tests that fail, each publishing a workspace, for page, form, block and media types, with aliases that come before and after each other: a type renamed and another made under its old name; one renamed to the name of a type deleted there; two that change names. The same tried on land-118 before `1242` and on 0.117.1, with what a failed publish leaves behind.
2. The same tried for a type of one kind taking a name of another kind, for a type’s fields, for data types and for templates.
3. Before any type is saved, one that is removed goes, and one that is renamed lets go of a name another takes.

No command and no operation is added. What a publish takes in is as it was, but for those that failed.

## Acceptance criteria

- [ ] A type renamed in a workspace with another made under its old name is published: page, form, block and media types, whatever the names are.
- [ ] So is one renamed to the name of a type deleted there, and two that change names.
- [ ] So is a type of one kind that takes the name a type of another kind leaves.
- [ ] Each keeps its key, its fields, its items and its template.
- [ ] Fields and data types that take each other’s names in one change are saved as the files have them.
- [ ] The doc says since when it has been so, and what a failed publish left behind.
- [ ] The three tests of `1242` publish again.
- [ ] The tests fail before the change, and pass after it on SQLite and Postgres.
