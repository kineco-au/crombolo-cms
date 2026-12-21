# 704 — A merge choice's default can follow who merges

**Epic:** S — Workspaces and changes · **Priority:** could · **Size:** S · **Release:** next
**Depends on:** 696, 702

## Story

As whoever declares a merge choice (an extension, or the site's config), I want its default to
depend on who is merging, so that a site's editors default to "Wait for the next release" while
its publishers default to "Publish now", and nobody has to remember to change it.

## Context

A merge choice (696, 702) has one default for everyone. Often the safe answer for one group is
the wrong one for another, so people either change it on every merge or leave a default that
suits nobody.

Asked for by another session.

## Decisions

1. **The sender's groups decide** for a sent workspace (maintainer, 2026-12-21): the sender sees
   their group's default at *Send for approval*, and that is what the last approval records unless
   the sender or an approver changes it (696). The default never shifts after sending.

## Proposed

- A declared choice may give `defaults`: user group aliases mapped to option keys, beside
  `default`. Whoever merges gets the option of the first of their groups listed, otherwise
  `default`. Each option must be one of the choice's own, checked at start-up as 696's are.
- Used everywhere a default is: shown in the merge view and *Send for approval*, taken when a
  merge or send leaves the choice out (CLI, API, import staging). For a sent workspace, the default
  is the sender's, taken at the send (decision 1).
- Recorded as today: the change's `choices` says the answer was a default (`default: true`).
- Nothing changes for a choice without `defaults`.

## Acceptance criteria

- [x] A choice with `defaults` shows each group its own default, and a merge or send that leaves
      it out records that default.
- [x] An unknown option or group in `defaults` refuses to start, naming it.
- [x] Without `defaults`, nothing changes.
- [x] Tests, docs (`docs/extensions.md` "Choices on a merge", `docs/configuration.md` for 702's),
      release notes.

## Implementation notes

- `merge-choices.ts`: `defaults` on `MergeChoice`, checked by `choiceProblems` (each option one of
  the choice's own); `choiceGroupProblems` names a group the site does not have; `groupDefaults`
  picks, for someone's groups, the option of the first group the choice's `defaults` lists that
  they are in (aliases matched without case); `withDefaults` and `choicesFor` give the choices at
  those defaults.
- Every default the server shows or records goes through them: `GET /choices`, the merge plan and
  the send check answer the asker's defaults; a merge, an import's staged workspace (700) and a
  change applied from another site settle with the merging person's.
- Decision 1: `send` stores the sender's group defaults on the request, inside the existing
  `workspace_request.choices` JSON (`defaults`), so no migration. The request view, *Changed
  choices* and the last approval's merge use them. A request sent before 704 holds none and takes
  `default`.
- Decision taken: an administrator's merge without approval of a waiting request takes its
  sender's defaults (the default never shifts after sending); of one never sent, the
  administrator's own.
- Decision taken: "the first of their groups listed" is read as the first entry in `defaults`
  the person belongs to, so the declaration fixes the order, not the user's group order.
- Start-up: groups are checked after the database opens (`core.ts`), for the config's bundles and
  `mergeChoices`, and again for an extension started later. Deleting a group a choice names stops
  the next start, naming it.
- The back office needed no change: it shows the `default` the server answers.
- Tests: `tests/merge-choices.test.ts` ("story 704"), `tests/site-merge-choices.test.ts`.
