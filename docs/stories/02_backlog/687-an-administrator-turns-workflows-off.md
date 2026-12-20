# 687 — An administrator turns workflows off

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** next
**Depends on:** 684

## Story

As an administrator, I want to turn workflows off for the whole site, even with workflows set up
and workspaces waiting, so that the site works as if they had never been set up.

## Context

Asked 2026-12-20. Stories `664`–`684` make every covered change go through a workspace's request.
Turning that off today means deleting every workflow file and deciding each waiting request by hand.

## Decisions

Taken 2026-12-20:

- **Workflows only go.** No approvals anywhere: Main takes every change, a workspace merges directly
  with no send, no requests reach the Inbox. Workspaces keep working as before workflows existed.
- **Each waiting workspace is decided** before the switch, *Accept* or *Reject*, one by one, for
  every workspace waiting or sent back on what is being turned off (revised 2026-12-20: the same
  for all workflows and for one, and by workspace, not item). *Accept* ends the workflows being
  turned off as passed over (story `672`'s *Not approved* record, the switch-off its reason, their
  approvers told): a workspace with no workflow left merges, recorded as merged without approval;
  one still waiting on another workflow carries on. *Reject* sends the whole workspace back.
- **The administrator chooses what becomes of the workflows,** under *Workflow configuration*:
  *Keep it* (the files stay and are ignored; turning workflows on again restores them as they were)
  or *Remove it*.
- **The switch is a toggle on the Workflows card in Settings** (story `674`), for administrators,
  stored as a site setting that `crombolo.config.ts` and an environment variable can also set;
  `crombolo workflows off|on` on the command line. Artboard 23.
- **Each workflow can be turned off on its own** (decided 2026-12-20): an *On* switch on its row
  of the Workflows card, `enabled: false` in its file (absent means on), `crombolo workflows
  off|on <workflow>`. Needs what changing a workflow needs (Settings and Code). A workflow that is
  off covers nothing: no refusal, nothing left out, no part in a new request. Turning it off asks
  first, in the same view as turning all of them off, titled *Turn off <workflow>*, listing the
  workspaces waiting on it, each accepted or rejected as above. Turning it
  on again covers from then on; nothing waiting is revived.
- **While off, the site behaves as if never set up:** nothing is covered, refused, left out, asked
  or shown, and story `682`'s check on rights asks for no new owner.

- **A workflow's own page** (artboards 27–29, approved 2026-12-20): Create workflow and Edit open
  the workflow as a page of its own, as a page type opens, not a view inside the card. The header
  holds the name with the alias beside it, locked, unlocked as a page type's is (the back office's
  own name-and-alias control), and three tabs: *Details* (*Covers*: *Pages under*, *Pages of
  type*, *Also include*, which replaces the designer's "Everything in"), *Stages* (the flow from
  *Sent* through each stage to *Merged* on the canvas, *Add a stage*, the selected stage's panel
  beside it: *Name*, *Approvers*, *How many*, *Sending back goes to*, *Remove*) and *Settings*
  (*Publishing*: the three switches; *Decisions*: *Self-approval*, *Comments on a decision*, *When
  this workflow changes*). *Delete* and *Save* are in the footer, as in the other views. Stages
  that run side by side (`after`) still show as such on the canvas.

## Acceptance criteria

- [ ] The toggle on the Workflows card; turning it off opens the view of artboard 23, listing each
      workspace waiting or sent back with Accept / Reject, and the choice for the workflows;
      *Turn off workflows* is enabled once all are chosen.
- [ ] The server does it as one operation, refusing it while anything is left undecided, and audits
      it; a merge that cannot go ahead (a conflict) stops it, naming the workspace, and nothing changes.
- [ ] Off: no gate in Main (669, 684), no left-out pages in imports (669), workspaces merge directly,
      no send, no request in the Inbox, no workflow lines in `workspace status`, `inbox`,
      `upgrade check` or the Content status check, no new-owner check (682), webhooks for approvals
      silent; the Workflows card shows "Workflows are off." above its list
- [ ] The Workflows card has *Create workflow* above its list and *Edit* and *Delete* on each row,
      on or off.
- [ ] A workflow turned off alone asks first for each workspace waiting on it, Accept or Reject,
      in the same view (`crombolo workflows off <workflow> --accept <ws>… --reject <ws>…`, refused
      while one is not named); then it covers nothing; an approved part ends as passed over, others carry
      on, a request left with no workflow merges; on again covers from then
      on; `enabled` read and written by the schema, the designer and the command line.
- [ ] A workflow's own page as artboards 27–29: name and locked alias in the header, the three
      tabs, Delete and Save in the footer; "Also include" in place of "Everything in"; the
      designer's behaviour (loops refused, the requests a change affects named before saving)
      unchanged.
- [ ] On again: kept workflows apply from then on; nothing waiting is revived.
- [ ] A setting in `crombolo.config.ts` or the environment wins over the toggle, which then shows it
      read only.
- [ ] `crombolo workflows off --accept <workspace>… --reject <workspace>… --keep|--remove` and
      `crombolo workflows on`; refused while a waiting workspace is not named.
- [ ] Tests on both databases: one workflow turned off with two workspaces waiting (one also under
      another workflow, one only under it); switching off with one workspace merged and one sent back; every
      gate open while off; on again; the config setting; and story `686`'s "no workflow set up"
      journey run again with workflows set up but turned off.
- [ ] `docs/workflows.md`, `docs/configuration.md`; release notes.

**Design:** artboards 23 (the card), 24 (turning all off) and 25 (turning one off), all approved
2026-12-20 in their final form. Artboard 23's card list was reworked: *Create workflow* above
the list, and *Edit* and *Delete* on each workflow's row (Delete asks first with `ask()`, and story
`674`'s finding when requests wait). They work whether workflows are on or off. Words: "On", "Off",
"Create workflow", "Edit", "Delete", the column "On", the tabs "Details", "Stages", "Settings", the sections "Publishing" and "Decisions", "Also include", "Turn off <workflow>", "Accept", "Reject", "Turn off workflows", "Waiting for approval", "Workflow configuration", "Keep it", "Remove it", "Cancel", "Workflows are off.".

**Styling:** the board fixes what is shown and where, not how it looks. The card's list is built as
the other Settings lists are (the Webhooks card and the designer's table: the same uui table, header,
row actions and *Create* button placement), and the toggle, choices and buttons use the back office's
own components and the crombolo colour theme, not the board's colours. The danger action uses the
theme's danger look, as 672's *Publish without approval* does.
