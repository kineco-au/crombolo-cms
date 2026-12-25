# 833 — Whoever may publish a change may undo it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.113.0
**Depends on:** —

## Story

As an editor, I want to undo a change I could have published, so that I can put my own mistake right without finding an
administrator.

## Context

Asked for by people who host Crombolo, 2026-12-25. Checked in the code at 0.112.0: `POST changes/{id}/revert` is refused
to anyone but an administrator, *Only an administrator reverts a change.* (`changes-api.ts`), with or without
`toWorkspace`. `crombolo revert` goes through the same route. A workspace is published by whoever holds each change's
permissions (story `650`), so the person who published a change often cannot undo it.

Read when planned: a revert asks nothing of a workflow, nor of the rule that Main takes changes only from a workspace, as
only administrators could make one. The back office has no button for it: `crombolo revert` and the API are the only ways.

## Decided

Planned 2026-12-25 with the maintainer.

- **No setting:** whoever holds the rights to publish everything in the change may undo it, the same on every site.
- **The rights are those held now,** not when the change was published.
- **Where a workflow covers anything in it, or Main takes changes only from a workspace,** the undo is put in a workspace
  holding everything as it was before the change, ready to send or publish. Nothing changes in Main until then.
- **An administrator** can undo at once in either case, as today, or choose to have it put in a workspace and sent
  through the workflow.
- **The back office gets an *Undo* button** in this story, on a published workspace's page, opened from the *Published*
  list of the Workspaces screen. Its design is drawn and approved before it is built. A change that was not published
  from a workspace is not in that list, and is undone from the command line or the API.

`toWorkspace` stays what it is: it undoes the change and reopens its work to carry on with. The undo put in a workspace
is the other way about, and has a name of its own in the API and the command.

## Design

Drawn and approved by the maintainer, 2026-12-25, with its words: <https://claude.ai/artifact/UDLP3bM9jFjHsYBUS4jirG>.

- *Undo* is in the foot of a published workspace's page, between *See it in History* and *Back to Main*.
- The dialog lists each thing and what becomes of it: *Goes back*, *To the recycle bin*, *Removed*.
- Where a workflow covers something, the dialog names both and the button is *Undo in a workspace*. An administrator has
  *Undo now* beside it.
- Where something was changed again since, the dialog names it and what changed it, and offers only *Close*.
- Once undone, the page says *Undone*, by whom and when, and has no *Undo*.

## Plan

1. **The design** is approved, above. Bring any change to it back to the maintainer.
2. **The rights:** one check, shared with publishing (`mergeRefusals`), of what the undo would write.
3. **The undo in a workspace:** each page, file and definition as it was before the change.
4. **The route and `crombolo revert`,** then the button.
5. **Docs and release notes,** which say that editors gain this.

## Acceptance criteria

- [x] Someone who holds every right that publishing the change would need, for each page, file and definition in it, may
      undo it, with or without `toWorkspace`. An administrator still may.
- [x] Someone lacking one is refused, and told what they lack.
- [x] Everything else about an undo stands: whole or not at all, and refused where something later touched the same
      things.
- [x] With `toWorkspace`, the reopened workspace belongs to whoever undid it.
- [x] The history names the person who did it. An agent acting for someone is held to that person's rights and to its
      own grants, and is named as one.
- [x] Where a workflow covers anything in it, or Main takes changes only from a workspace, the undo opens a workspace
      holding everything as it was before the change, and nothing in Main changes until that is published.
- [x] An administrator may undo at once in either case, or choose the workspace, in the back office, the API and
      `crombolo revert`.
- [x] The *Undo* button is as the approved design, offered only to those who may.
- [x] `crombolo revert`, in a site's own folder and with `--profile`, follows the same rule and gives the same refusal,
      with `-o json`, and a test runs it as someone who may and someone who may not.
- [x] `docs/changes.md` and `docs/permissions.md` say who may, with tests on SQLite and Postgres and release notes. (Postgres runs in CI.)

The last waits for Postgres, which runs in CI. The browser test (`tests/browser/change-undo.browser.ts`) has not run.

## Implementation

- **`packages/server/src/change-undo.ts`** reads a change as what undoing it writes, and describes that, with what
  publishing it did, as the plan a publish reads. `mergeRefusals`, `fileRefusals` and `coverageOf` (taken out of
  `workspaceCoverage`) are asked of it, so there is no second set of rules. A page in the recycle bin is asked about where
  it goes back to.
- **`GET changes/{id}/revert`** says what an undo would do, held to the same rights; `GET changes/{id}?undo=true` says
  `mayUndo`, for the button. `POST` asks the rights, the workflows and what is in the way again under the locks.
- **`inWorkspace: true`**, `--in-workspace` on the command line, puts the undo in a workspace, *Undo <name>*, of whoever asks.
  It is so without asking for anyone but an administrator where a workflow covers any of it or `mainWorkspaceOnly` is on.
  `toWorkspace` is refused there: nothing was undone for its work to be reopened over.
- **An undo in Main now also puts back** where pages were, their order, their place among the pages beside them, and pages since
  deleted for good. A publish and a move keep each page's place from 0.113.0 (`sortOrder` in `places/`); no migration.
- **An undone delete is recorded as `unrecycle`,** so undoing the undo puts the page in the recycle bin again.
- **`runs/{id}/revert`** refuses a change made on the site to anyone but an administrator, as it asked other rights.
- **What undoing does is asked as well as what publishing did:** someone who may publish a new page but not delete one is
  refused the undo of it.
- **Not held in a workspace,** and said in `notBack`: a draft on top of a live version, and a schedule the change set. A
  workflow or a member type is refused there by name.
- **Undoing a later change first** does not clear the way for the earlier one: the later one's undo touched the same page.
  That is as it was.
