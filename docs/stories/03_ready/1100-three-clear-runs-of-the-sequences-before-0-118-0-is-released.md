# 1100 — Three clear runs of the sequences before 0.118.0 is released

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As the maintainer, I want the random sequences to find nothing three times running before 0.118.0 goes out, so that a release which rewrites where content goes is known not to have broken it.

## Context

Asked for by the maintainer, 2026-12-29, for 0.117.0 (`938`), and moved here on 2026-12-30: 0.117.0 is released without waiting for a clear run.

0.118.0 rewrites the code the sequences try (`1087` to `1099`), so they are its safety net. This is the last story of the release to close.

## Acceptance criteria

- [ ] Before 0.118.0 is released, with every story in it merged: three runs of the sequences in a row find nothing, each twenty minutes on SQLite and twenty on Postgres from new seeds, with the second site of `1049`.
- [ ] Any fault, in Crombolo or in the rules, is fixed and starts the count again; none is put on the list.
- [ ] The full suites pass on the same code.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it is runs of what is there.
