# 909 — A value for a field Main removed is asked about in every order

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 892

## Story

As someone publishing a workspace, I want to be told when what I typed is for a field Main no longer has, whatever else I did in between, so that nothing I wrote is lost without a word.

## Context

Reported by people who host Crombolo, 2026-12-26, on 0.115.0 with SQLite, schema files and `mainWorkspaceOnly: true`. The maintainer asked for every bug found to be fixed in 0.116.0.

1. A page type has fields `a` and `b`, and a page of it is live. Workspace V types a value for `b`. Workspace R removes `b` from the type and is published.
2. V then saves any definition, even a data type nothing uses, and is published with nothing accepted: 200, and nothing is asked. The value is not on the page.
3. With no definition saved in V, or one saved before R was published, the answer is a 409 asking for `value-on-removed-property`, as it should be.

From reading: the question (`sharedNoLongerFits`, `packages/content/src/workspace-merge-run.ts`) is asked only of the fields a page's plan takes. A save of a definition builds V's own types from files
that already follow Main's, without `b`, so the page is compared without it. Whether the value is still kept, and would come back with the field, was not checked.

## Acceptance criteria

- [x] A test shows it first, with the definition saved after the removal, before it, and not at all; the story says whether the value was kept.
- [x] The same question is asked in every order, in the back office, over the API and by `crombolo workspace publish`. Accepted, the value is kept with the removed field and comes back with it.
- [x] The same holds for a media item, a Library item, a value in one language, a field moved out with a composition, and a page made in the workspace.
- [x] A field the workspace itself removed is not asked about as though Main had.
- [x] *Changes* and `crombolo workspace changes` show the value until it is published, not only the publish.
- [ ] No new command. The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

**What was wrong.** The value was not kept. A page's plan was read with the workspace's own types. Built after the removal they never had the
field, not even as a removed one, so the value was passed over, was in no change shown, and was dropped with the workspace. With no
definition saved the workspace had no types of its own and read Main's, which still hold the field as removed; with one saved
before, its copy did. An update from Main builds nothing where the workspace has no types yet, so it asked as it should.

Two more ways to the same loss were found by the tests:

- A field that came from a composition was never asked about, in any order: only the page type's own fields were looked at.
- A workspace that took a composition off a type, or added a field and removed it again, could not be published once something was
  written in that field: the publish failed with a 500.

**What it does now.**

- `#mergePage` (`packages/data/src/repositories/documents.ts`) also reads Main's properties that the workspace's values are on, whatever its types
  have. A field one of the two types lacks carries its `property`: which it is, the type it is on, and whether Main's type has it now.
- `sharedNoLongerFits` (`packages/content/src/workspace-merge-run.ts`) asks about each value the publish takes whose property Main's type has not,
  unless the workspace itself gave or took it: its own definition files begin or cease to name the property, or the
  composition it is from (`itsOwnDoing`).
- The save in Main keeps the value on that property (`keptOn`), also where the type no longer has it at all.
- *Changes* and `crombolo workspace diff` read the same plan, so they show the value, under the field's name. There is no
  `crombolo workspace changes`; `workspace diff` is that command.

Tests: `tests/value-on-removed-field.test.ts`, and the command line, in a site's folder and with `--profile`, in
`tests/workspace-operations-cli.test.ts`.
