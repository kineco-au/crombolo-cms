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

- [ ] `crombolo site revert --last` reverts the newest import, saying which.
- [ ] Back up and restore ends with undoing the restore, and its test passes.
