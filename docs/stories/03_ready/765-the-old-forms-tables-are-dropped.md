# 765 — The old forms' tables are dropped

**Epic:** J — Forms · **Priority:** should · **Size:** S · **Release:** 0.110.0
**Depends on:** 752

## Story

As a site's owner, I want what the old forms left in the database gone, so that nothing is kept that
nothing uses.

## Context

Story `752` took the old forms out of 0.109.0 and left their tables for a release, empty of answers, so
that servers could be replaced one at a time (its decision 1).

## Acceptance criteria

- [ ] A contract drops `form_handler_run`, `form_handler_secret` and `content_type.form_key`, naming the
      expands that added them; the release is declared `breaking`, and its notes say what that means on
      several servers.
- [ ] The daily pass over `form_handler_run` goes, and `crombolo forms entries`.
- [ ] It is undone in every test rewind.
- [ ] Tests on SQLite and Postgres.
