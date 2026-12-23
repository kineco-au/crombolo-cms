# 778 — *Publish to Main* schedules, publishes with descendants and unpublishes

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.110.0
**Depends on:** 703, 704, 716

## Story

As an editor on a site whose Main takes changes only by a merge, I want to schedule a page, publish it
with the pages below it, or take it down from *Publish to Main*, so that each takes one step there, as
publishing does.

## Context

Asked by the maintainer, 2026-12-23. Story `703` put *Publish to Main* in the place of *Save and
publish*, whose menu held *Schedule publish*, *Publish with descendants* and *Unpublish*. They went
with it, as its decision 2 under "Decisions taken" records. To schedule a page a person now opens a
workspace, schedules it there and merges the workspace, and one merged after the time chosen is late.

On the command line `content publish` takes `--at`, `--until` and `--descendants` beside `--merge`.
`content unpublish` has no `--merge`.

## Decisions

Approved by the maintainer, 2026-12-23, with the design:

1. **All three go in *Publish to Main*'s menu,** each going to Main in one step as its main click does:
   a workspace named after the page, merged at once, the tab staying in Main.
2. **Where the site asks a question at a merge,** its options stay at the top of the menu, with the
   three below a line.
3. ***Schedule publish* asks that question in its dialog,** beside the times, with the person's default
   picked (story `704`): a default such as "Wait for the next release" could make a page miss its time
   with nobody told. Taking the default unasked was offered and not chosen.
4. ***Publish with descendants* and *Unpublish* take the default,** as the main click does.
5. **The question goes in Umbraco's dialog through a small opening in the fork** (asked, 2026-12-23),
   which the plugin fills. A dialog of our own, and a second dialog after it, were offered and not
   chosen.

Taken as defaults, not asked:

- **Each shows only to those who may do it,** as in Umbraco's own menu: *Unpublish* needs that
  permission.
- **Where *Publish to Main* does not show, nothing changes:** a page a workflow covers, one not saved
  yet, one the person may not publish, and a site that asks more than one question.
- **Pages only.** Library items have no *Publish to Main*.

## Design

Approved 2026-12-23: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 38. A merge that fails shows artboard 34's message.

## Acceptance criteria

- [ ] Where Main takes changes only by a merge, *Publish to Main* is a split button whose menu holds
      *Schedule publish*, *Publish with descendants* and *Unpublish*, each only for those who may do it.
- [ ] With one merge choice declared, the menu holds its options, a line, then the three.
- [ ] *Schedule publish* opens today's dialog. Its times are in Main once it is confirmed, the page is
      published and taken down at them, and the tab is still in Main.
- [ ] With one merge choice declared, that dialog asks it, the person's default picked, and the merge
      records the answer given. With none, the dialog is as it was.
- [ ] *Publish with descendants* and *Unpublish* open today's dialogs, reach Main in one step, and
      record the choice's default.
- [ ] Each is recorded as a merge made by hand is: the change, the audit log's entry and
      `Crombolo.WorkspaceMerged`.
- [ ] A dialog that is cancelled leaves no workspace behind and nothing typed is lost.
- [ ] A merge that fails, one refused because a workflow covers a page below included, leaves the
      change in its workspace and switches the tab there, saying why.
- [ ] `crombolo content unpublish <page> --merge`, with `--choice`, does the same, refused and ignored
      where `content publish --merge` is. `content publish --merge` with `--at`, `--until` and
      `--descendants` is held by tests. `cli:spec` updated.
- [ ] Unit tests of the menu, server tests on SQLite and Postgres, and a browser test of each of the
      three, run in CI.
- [ ] `docs/workspaces.md`, "Publishing to Main in one step", and the release notes.

## Notes for the build

- `publishToMain` (`publish-to-main-model.js`) takes what to run in the workspace: `saveAndPublish()`
  today, and `schedule()`, `publishWithDescendants()` and `unpublish()` of the same context here, as
  `covered-save.js` calls them for *Publish without approval*.
- It opens the workspace before it runs them, so before the dialog; one that wrote nothing is discarded,
  which covers a dialog that is cancelled.
- The schedule dialog is the vendored client's
  (`publishing/schedule-publish/modal/document-schedule-modal.element.ts`). The opening holds nothing
  by itself, so the dialog is unchanged on a site that asks no question. The fork's branch is pushed
  before `main`.
- `GET /publish-to-main/{page}` asks for `update` and `publish` only: it has to say whether the person
  may unpublish.
