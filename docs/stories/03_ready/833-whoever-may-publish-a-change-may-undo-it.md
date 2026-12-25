# 833 — Whoever may publish a change may undo it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** —

## Story

As an editor, I want to undo a change I could have published, so that I can put my own mistake right without finding an
administrator.

## Context

Asked for by people who host Crombolo, 2026-12-25. Checked in the code at 0.112.0: `POST changes/{id}/revert` is refused
to anyone but an administrator, *Only an administrator reverts a change.* (`changes-api.ts`), with or without
`toWorkspace`. `crombolo revert` goes through the same route. A workspace is published by whoever holds each change's
permissions (story `650`), so the person who published a change often cannot undo it.

## To decide, when planned

- **Whether a site can keep it to administrators,** by a setting, and which way it is by default.
- **What counts as the rights to publish it:** the rights its publish needed then, or those it would need now, where
  permissions or a workflow have changed since.
- **A change a workflow approved:** whether undoing it needs approval too, or only the rights.

## Acceptance criteria

- [ ] Someone who holds every right that publishing the change would need, for each page, file and definition in it, may
      undo it, with or without `toWorkspace`. An administrator still may.
- [ ] Someone lacking one is refused, and told what they lack.
- [ ] Everything else about an undo stands: whole or not at all, and refused where something later touched the same
      things.
- [ ] With `toWorkspace`, the reopened workspace belongs to whoever undid it.
- [ ] The history names the person who did it. An agent acting for someone is held to that person's rights and to its
      own grants, and is named as one.
- [ ] The back office offers it only to those who may.
- [ ] `crombolo revert`, in a site's own folder and with `--profile`, follows the same rule and gives the same refusal,
      with `-o json`, and a test runs it as someone who may and someone who may not.
- [ ] `docs/changes.md` and `docs/permissions.md` say who may, with tests on SQLite and Postgres and release notes.
