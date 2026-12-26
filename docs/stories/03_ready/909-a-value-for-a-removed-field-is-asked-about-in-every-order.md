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

- [ ] A test shows it first, with the definition saved after the removal, before it, and not at all; the story says whether the value was kept.
- [ ] The same question is asked in every order, in the back office, over the API and by `crombolo workspace publish`. Accepted, the value is kept with the removed field and comes back with it.
- [ ] The same holds for a media item, a Library item, a value in one language, a field moved out with a composition, and a page made in the workspace.
- [ ] A field the workspace itself removed is not asked about as though Main had.
- [ ] *Changes* and `crombolo workspace changes` show the value until it is published, not only the publish.
- [ ] No new command. The docs say so, with tests on SQLite and Postgres and release notes.
