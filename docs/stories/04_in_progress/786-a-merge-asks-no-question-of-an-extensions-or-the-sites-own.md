# 786 — A merge asks no question of an extension's or the site's own

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** next
**Depends on:** —

## Story

As someone merging a workspace, I want to be asked only what Crombolo itself needs to know, so that
the merge is one plain step and *Go live* (story `785`) cannot be mistaken for another question.

## Context

An extension (story `696`) or the site's config (story `702`) can ask a question of every merge, with a
default for each user group (story `704`). Crombolo records the answer and gives it no meaning. It is
asked in the merge, *Send for approval*, the Inbox, *Publish to Main* and its *Schedule publish* (stories
`703`, `778`), and at the command line.

The maintainer decided on 2026-12-24 to remove it, accepting that extensions and sites that use it break.

## Decisions

Taken by the maintainer: the feature goes altogether, with no replacement.

Taken as defaults, not asked:

- **A site still starts.** `mergeChoices` left in `crombolo.config.ts` or in an extension is ignored, and
  named in the start-up log, `crombolo status` and `crombolo upgrade check`.
- **Answers already recorded stay in the database.** Both `choices` columns are left, so servers of the
  release before keep running beside this one. Nothing writes or shows them.
- **`--choice` is refused** as any unknown flag is.
- **An answer sent by a site of an earlier release** is ignored, and the merge goes ahead.

## Acceptance criteria

- [x] The merge, *Send for approval*, the Inbox, *Publish to Main* and *Schedule publish* ask no such
      question. *Publish to Main*'s menu keeps its other actions.
- [x] `mergeChoices` is gone from the config's and the extension's types, and one left behind is ignored
      and named as above.
- [x] `--choice` is gone from every command, as is `crombolo approvals choose`, and `choices` from their
      output. `cli:spec` updated.
- [x] `GET workspaces/choices`, the request's choice route and the `merge-choices` capability are gone. A
      merge, a send or a staged import that still carries `choices` works, ignoring them.
- [x] `Crombolo.WorkspaceMerged`, the change, its bundle and the audit log no longer carry answers.
- [x] A workspace sent for approval with an answer before the upgrade is approved and merged as any other.
- [x] Nothing of it is left in the code but the migration and what names a leftover `mergeChoices`.
- [x] Tests, `docs/extensions.md`, `docs/configuration.md`, `docs/workspaces.md`,
      `docs/remote-protocol.md`, `docs/api/surface.json`, and release notes that say what breaks and what
      to remove.

## Notes

- `packages/server/src/merge-choices.ts` is the centre of it; `packages/cli/src/support/merge-choices.ts`
  and the plugin's `merge-choices.js`, `merge-choices-model.js` and `schedule-question.js` are the rest.
- `choicesFor` in `packages/transfer/src/check.ts` and `GET /workspaces/save-choices` are other things of
  similar name, and stay.
- The fork's schedule dialog keeps a place for the question
  (`document-schedule-modal.element.ts`). Taking it out needs the fork branch pushed first.
- Built before `785`, which would otherwise carry the question into its calls.

## Implementation

- **What is left of it** is named, not read. `retiredSettings` (`config.ts`) has *mergeChoices
  (crombolo.config.ts)*, whatever it holds. `bundlesWithMergeChoices` (`extension-shape.ts`) finds an
  extension's: by what a bundle the config imports declares, and in an installed one's source, so nothing is
  started to find it. The start-up log warns of each, also for an extension started later.
- **`crombolo status`** lists them in `warnings`. It now lists every retired setting there, such as
  `workspacesRequired`, which only the log and `upgrade check` named.
- **`crombolo upgrade check`** has the config's in `retiredSettings` and the extensions' in a new
  `mergeChoices`, a list of their ids. It blocks nothing, and `--fix` leaves it.
- ***Publish to Main*** always has that name, and its menu holds *Schedule publish*, *Publish with
  descendants* and *Unpublish*. A site that declared more than one question now has the button too.
- **The fork's schedule dialog** still makes a `crombolo-schedule-question`. Nothing defines it, so it is
  an empty element that takes no room.
- **The database** is as it was: migration 150 and both `choices` columns stay, and nothing reads or writes
  them.
- **Tests:** `tests/merge-choices-left.test.ts` (what is left behind and named, `choices` still sent, a
  workspace sent with an answer before the upgrade, `--choice` refused), `tests/remote-apply.test.ts` (a
  staged import that carries them), and `tests/publish-to-main.test.ts` and
  `tests/browser/publish-to-main.browser.ts` (the button, its menu and the schedule dialog).
