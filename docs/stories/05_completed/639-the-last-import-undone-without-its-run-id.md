# 639 — The last import undone without its run id

**Epic:** S — Workspaces and changes · **Priority:** could · **Size:** S · **Release:** 1.0
**Depends on:** —

## Story

As a developer who has just restored or imported a site, I want to undo it without copying a run id,
so that undoing is a step I can follow and a walkthrough can show.

## Context

Found writing Back up and restore (`613`): `site import` ends "`crombolo site revert <run>` puts it
back", with a 36-character id. `site runs` lists them. A reader following a walkthrough cannot copy
an id that differs each time, so the walkthrough leaves undoing out.

## Plan

- `crombolo site revert --last`: reverts the newest run that has not been reverted, naming it first.
- `site import` ends with `crombolo site revert --last puts it back` when its run is the newest.

## Tests

- `--last` reverts the newest run, and a second `--last` the one before.
- With nothing to revert it says so, changing nothing.

## Acceptance criteria

- [x] `crombolo site revert --last` reverts the newest import, saying which.
- [x] Back up and restore ends with undoing the restore, and its test passes.

## Where it is

**Built (2026-12-18).** `crombolo site revert --last` reverts the newest import still standing, naming it
first; a second goes back one more; with none it says `Nothing to revert.` `site import` ends with it
when its run is the newest. With a profile it reads the remote's runs.

A revert is refused while a later run touches the same pages, and the first revert is such a run: two
imports of the same page are undone one at a time only with their ids.

Back up and restore ended with `site revert --last` until 637 changed it to restore a backup, which ends
with `restore --last`.

Tests: `tests/content-revert.test.ts`, `tests/cli.test.ts`.
