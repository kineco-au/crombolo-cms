# 693 — A workflow's page lists the workspaces in it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** to decide
**Depends on:** 687

## Story

As an administrator, I want to see from a workflow's own page which workspaces are in it and where
each stands, so that I can follow its work without opening the Inbox as an approver.

## Context

Asked 2026-12-20. The Inbox lists what waits for the person looking; nothing lists everything a
workflow holds. Design: artboard 30 and the *In progress* column on artboard 23, approved 2026-12-20.

- **A fourth tab, *In progress*,** on the workflow's page (story `687`): each workspace waiting at a
  stage of it, sent back by it, or approved and scheduled, with *Workspace*, *Sent by*, *Stage*
  (its name and how many of how many have approved), *State* (*Waiting*, *Sent back*,
  *Scheduled · <when>*) and *Sent*; filters *All*, *Waiting*, *Sent back*, *Scheduled*, each with
  its count; *Open* opens the workspace read only, as an approver's look round does (story `667`).
- **The Workflows card's list** gains an *In progress* column, the count of those in it, linking to the
  tab.
- **Who:** administrators, read only; nothing is decided from here.
- **Command line:** `crombolo workflows show <workflow>` lists them, `--json` too.

## Acceptance criteria

- [ ] The tab and the column as artboards 30 and 23; administrators only, others see neither.
- [ ] A workspace under two workflows is listed on each, with its stage in that one.
- [ ] `crombolo workflows show` lists the workspaces; the remote protocol's workflow route carries
      them for an administrator's credential.
- [ ] Tests on both databases; `docs/workflows.md`; release notes. New words: "In progress",
      "Sent by", "Stage", "State", "Sent", "Waiting", "Sent back", "Scheduled", "Open".
