# 693 — A workflow's page lists the workspaces in it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.106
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

- [x] The tab and the column as artboards 30 and 23; administrators only, others see neither.
- [x] A workspace under two workflows is listed on each, with its stage in that one.
- [x] `crombolo workflows show` lists the workspaces; the remote protocol's workflow route carries
      them for an administrator's credential.
- [x] Tests on both databases; `docs/workflows.md`; release notes. New words: "In progress",
      "Sent by", "Stage", "State", "Sent", "Waiting", "Sent back", "Scheduled", "Open".

## Implementation notes

- **No migration.** `WorkspaceRequestRepository.scheduledAfter` reads the requests merged on
  approval whose time is still to come.
- **One place works it out:** `WorkspaceRequests.inProgress` (`packages/server/src/workspace-requests.ts`),
  one row per workspace and workflow (`InProgress`): a waiting request's parts still waiting,
  with their waiting stages and approvals of needed; a sent-back request's part in state
  `sent-back`, with the stage its last `sent-back` step names; a merged request whose
  `publishAt` is ahead, its parts `approved`. Waiting first, then sent back, then scheduled.
- **Routes:** back office `approvals/workflows` adds `inProgress` (the count) on each workflow
  for an administrator only; `approvals/workflows/{alias}/workspaces` lists them (403
  otherwise). Remote `workflows/{workflow}` (alias or name; Settings or an administrator;
  `inProgress` only for an administrator), offered as `workflow-workspaces`.
- **Opening one:** `looksRound` (`workspaces.ts`) is also true for an administrator (not a CI
  credential) on a workspace whose latest request waits or was sent back (`inAWorkflow`), so
  `GET /workspaces` marks it `reviewing` and the switch keeps it read only, as story 667's look
  round. *Open* calls `switchWorkspace` and goes to the Content section.
- **Back office:** `workflow-designer.js` (the column, the tab after *Settings*, before
  *Source*), `workflow-workspaces-model.js` (pure: `stageWords`, `stateWords`, `stateColor`,
  `filterPills`, `inFilter`, `mayOpen`, `shownDay`, `shownMoment`), `workflowWorkspaces` in
  `workflow-client.js`.
- **Command line:** `crombolo workflows show` asks the site's workflow route, in process here,
  when the site has a database; the lines under *In progress* and `workspaces` in `--json`
  (`inProgressOf`, `inProgressLine` in `packages/cli/src/support/workflows.ts`).
- **Tests:** `tests/workflow-workspaces.test.ts` (both databases: two workflows, one waiting on
  both with its stage in each, one sent back by one, one scheduled; the counts; others refused;
  opened read only; the remote route), a test in `tests/workflows-off-cli.test.ts`, and
  `workflow-workspaces` in the discovery list of `tests/remote.test.ts`. No
  browser test was written: the tab is covered by the model's tests and the routes'.

### Decisions taken while building (the maintainer away)

- A workspace **sent back** is listed only on the workflow that sent it back, as the story says
  ("sent back by it"); one sent back with every part withdrawn (Main changed while it waited,
  or workflows turned off) is on none.
- A waiting workspace is listed on a workflow only while **its part of that workflow waits**;
  once that workflow approved, it waits on the others only.
- A **scheduled** row has no *Open*: the workspace was merged on its last approval and cannot
  be opened.
- *Open* is allowed by letting an administrator **look round** any workspace waiting or sent
  back, the same read-only access an approver has, rather than a separate route.
- The tab sits **after *Settings* and before *Source*** (the board has no *Source* tab).
- `workflows show` lists the workspaces only **to an administrator**, and says nothing of them
  where the site has no database yet; no new flags.
- Words beyond the approved ones: *Approved* in the Stage column for a scheduled row (on the
  board), *All*, the filters group labelled "Show", the count link's label "In progress: <n>"
  for screen readers, the refusal "Only an administrator sees the workspaces in it.", the
  remote's "There is no workflow called "<name>"." and "You do not have access to workflows.",
  and the command line's *none* under *In progress*.
