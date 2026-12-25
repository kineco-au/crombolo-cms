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

- [ ] Someone who holds every right that publishing the change would need, for each page, file and definition in it, may
      undo it, with or without `toWorkspace`. An administrator still may.
- [ ] Someone lacking one is refused, and told what they lack.
- [ ] Everything else about an undo stands: whole or not at all, and refused where something later touched the same
      things.
- [ ] With `toWorkspace`, the reopened workspace belongs to whoever undid it.
- [ ] The history names the person who did it. An agent acting for someone is held to that person's rights and to its
      own grants, and is named as one.
- [ ] Where a workflow covers anything in it, or Main takes changes only from a workspace, the undo opens a workspace
      holding everything as it was before the change, and nothing in Main changes until that is published.
- [ ] An administrator may undo at once in either case, or choose the workspace, in the back office, the API and
      `crombolo revert`.
- [ ] The *Undo* button is as the approved design, offered only to those who may.
- [ ] `crombolo revert`, in a site's own folder and with `--profile`, follows the same rule and gives the same refusal,
      with `-o json`, and a test runs it as someone who may and someone who may not.
- [ ] `docs/changes.md` and `docs/permissions.md` say who may, with tests on SQLite and Postgres and release notes.
