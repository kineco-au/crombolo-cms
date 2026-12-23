# 765 — The old forms' tables are dropped

**Epic:** J — Forms · **Priority:** should · **Size:** S · **Release:** 0.110.0
**Depends on:** 752

## Story

As a site's owner, I want what the old forms left in the database gone, so that nothing is kept that
nothing uses.

## Context

Story `752` took the old forms out of 0.109.0 and left their tables for a release, empty of answers, so
that servers could be replaced one at a time (its decision 1).

A Library form is made an element after the migrations have run, by `content_type.form_key`
(`adoptLibraryForms`, from the schema's boot). A site that comes straight from 0.108.0, or one on 0.109.0
whose code has no type for its Library forms, would lose which form each showed if the column went first.

## Decisions

The maintainer's, 2026-12-23:

1. **A site whose old forms are not all converted is refused the upgrade.** Nothing is changed: what is
   left is named, with the way on, which is 0.109.0 and `crombolo upgrade check --fix`. Converting first
   and then dropping, and dropping with a release note, were offered and not chosen.

Settled before, in story `752`: `form_entry.library_key` stays, as entries from before are filtered by it.

## Acceptance criteria

- [ ] A database that still has a Library form of before, or a handler run waiting or running, is refused by
      `crombolo upgrade` and at a start that would migrate, before any migration runs or a backup is taken:
      each is named, with what to do. `crombolo upgrade check` says the same.
- [ ] A site straight from 0.108.0 with none of these is upgraded in one step.
- [ ] A contract drops `form_handler_run`, `form_handler_secret` and `content_type.form_key`, naming the
      expands that added them; the release is declared `breaking`, and its notes say what that means on
      several servers.
- [ ] The daily pass over `form_handler_run` goes, and `crombolo forms entries`.
- [ ] It is undone in every test rewind.
- [ ] Tests on SQLite and Postgres: each refusal, with the database as it was after it; a converted site; one
      with no forms. An upgrade from 0.108.0 end to end.
- [ ] `docs/packaging-and-upgrades.md` and the release notes: a site with old forms goes through 0.109.0.
