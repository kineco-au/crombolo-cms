# 692 — Approvals per page are removed

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** after 0.106
**Depends on:** 669, 687, 691

## Story

As the maintainer, I want the code of approvals per page gone, so that nothing can start, decide or
finish a page's own request, and there is one approval system to look after.

## Context

Asked 2026-12-20, taken from story `619`'s first criterion and brought forward from 1.0. Since story
`669` no page is sent for approval on its own: the per-page send answers `410` and the bottom bar's
*Send for approval* and *Request unpublish* are gone. What is left is the path that finishes a
request already open when a site upgraded ("requests from before", `docs/workflows.md`): deciding it
in the Inbox, `crombolo approvals approve|send-back|withdraw <page>`, a page's Workflow tab and its
request graph, the remote protocol's page routes, `onEdit`, `perPageRequests` in `crombolo upgrade
check`, and the engine and tables behind them.

## Decided 2026-12-20

- **An upgrade is refused while a page's request is still open** (`619`'s rule): `crombolo upgrade
  check` and the migration name each open request, page and stage, and say to approve, send back or
  withdraw it on the release before. A site with none upgrades as usual.
- **Then everything of the per-page path goes:** its routes are removed, not stubbed (`404`, as for
  any route that never was); the `approvals` commands no longer take a page; the Inbox, the Workflow
  tab and `approvals list --history` show workspaces only; `onEdit` is no longer read or written
  (a file still carrying it is accepted and the key ignored, as an unknown key is); a migration
  of this release deletes the requests that belong to a page, after the check above.

## Decided 2026-12-21

- **The request tables stay.** Since story `664`, `approval_request`, `approval_step` and
  `approval_history` hold each workspace's requests too, so only a page's rows go. Columns nothing
  reads afterwards go on story `619`'s list: dropping one makes every server of a cluster step aside.
- **Requests already decided are deleted.** The audit log and the page's History keep who decided,
  when and at which stage; the comments written with them are lost, which the release notes say.
- **The page's Workflow tab goes.** The Info tab has a section below *General* in its place, for each
  workflow covering the page: "Workflow: <name>", "Edit this workflow" for whoever may change
  workflows, and its stages from *Sent* to *Merged*, each with the groups that approve it. A page no
  workflow covers, or whose workflow is turned off, has no section.
  **Design:** approved 2026-12-21, <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 35.
- **`workflows update --on-edit` is refused,** saying it no longer does anything.
- **The upgrade check looks for open requests whatever the workflows switch says:** today it lists none
  with workflows off.
- **Kept, as workspaces use them:** the stage rules, stages nobody can approve, webhooks,
  self-approval, comments on a decision, and `scheduling`.
- **Built after** `698`, `699` and `714`.

## Plan

1. **The list first:** every route, command, flag, screen, setting, port, table and test that serves
   a page's own request, by grep of the request repository, `perPageRequests`, `onEdit`, the
   `approvals` routes taking a page and the 410 stub; recorded in this story before anything goes.
2. The upgrade refusal and its migration.
3. Removal, by the list; `tests/dialect-skips.test.ts`, `covered-in-main.test.ts` and the API
   surface snapshot kept true; the fork untouched unless a seam only serves this path.

4. The tests that make a page's request through `asBefore669` (about 20 files) are moved to a
   workspace's request, or removed where they test only the page's path: listed here, so no rule of a
   workspace's loses its test.

## Acceptance criteria

- [x] The list in this story, agreed by what was removed.
- [x] An upgrade with a page's request open is refused, naming it; without one it upgrades; tests
      on both databases, with the migration undone in every test rewind.
- [x] A site with decided page requests upgrades with them gone, and every workspace's request and its
      history as they were.
- [x] A page has no Workflow tab; its Info tab shows each workflow covering it, as artboard 35.
- [x] Every per-page route answers `404`; no command, screen or tool offers a page's request; a test
      walks the routes (as `covered-in-main.test.ts` does for document writes) so one cannot come
      back unnoticed.
- [x] `docs/workflows.md` loses "Requests from before" and every mention of a page's request;
      `docs/remote-protocol.md`, `docs/operations.md`, `cli:spec`, `build:template`, `api:snapshot`;
      release notes, with the upgrade note: finish every page's request before upgrading.
- [x] Story `619`'s first criterion points here.

## The list (2026-12-21)

Found by grep of `ApprovalRepository`, `perPageRequests`, `onEdit`, the `approvals` routes taking a
page and the `410` stub, before anything went.

**Server** (`packages/server/src`)
- `approvals.ts`: `send` and `PER_PAGE_RETIRED`, `approve`, `sendBack`, `withdraw` of a page's
  request; `beforeSave`, `afterSave`, `withOpenRequest`, `afterDirectPublish`, `scheduleFired`,
  `sweepScheduled`, `sweepStalled`; `forPage`, `waitingFor`, `byKeys`, `inFull`, `inFlight`,
  `finished`, `requests`; `finish`, `approved`, `unpublishable`, `clearSchedule` and a page's
  webhooks (`STEP_EVENTS`, `announce`); `perPageSends`. Kept, as workspaces use them: the
  stages' engine (`settle`, `reach`, `view`, the decision, its locks), `startWorkspace`,
  `ofWorkspace`, `decideWorkspacePart`, `endWorkspace`, `stagesNobodyCanApprove`, and the gate
  `publishRefusal(s)`, `branchRefusal`, `newPageRefusal`, which a merge asks.
- `approvals-api.ts`: `page/:key`, `page/:key/send`, `request/:key`, `request/:key/approve`,
  `…/send-back`, `…/withdraw`, `waiting`, `in-flight`, `history`, `requests`; `active` no longer
  counts a page's request.
- `remote-approvals.ts`: `approvals/pages/:key/{send,approve,send-back,withdraw}`; `approvals`
  lists workspaces only.
- `inbox.ts`: a page's request in the Inbox (`InboxApproval`, its list and count).
- `jobs.ts`: the schedule job telling the engine what fired, and the two sweeps.
- `workspace-requests.ts`: `perPageRequestsOpen` moves to the migration (`pageRequestsOpen`).
- `adapters/health.ts`: the status check counts workspaces only.
- `node-operations.ts`, `core.ts`, `server.ts`: `asBefore669` keeps only Main ungated, for tests
  seeding covered pages in Main; it makes no request.
- `@crombolo/content` `ApprovalsGate`: `beforeSave`, `afterSave`, `afterDirectPublish`, and their
  calls in `operations.ts`.
- `@crombolo/data` `workflow-store.ts`: `syncWorkflows` restarts or withdraws workspaces' parts
  only; `ApprovalRepository`'s page reads (`openFor`, `openAmong`, `forNode`, `open`,
  `scheduled`, `finished`, `newest`, `waitingUnder`, `setEvent`).

**Command line** (`packages/cli`)
- `approvals approve|send-back|withdraw` take a workspace only; `--comment` is refused, naming
  `--note`; `approvals list` lists workspaces only, `--history` too; `items` goes from its output.
- `upgrade check`: `perPageRequests` names each with its stage, whatever the workflows switch
  says, and blocks.
- `workflows update --on-edit` is refused; `workflows show` no longer says `on edit`.
- `workflows check`, `support/workflows.ts`: count workspaces only.

**Files and settings**
- `onEdit`: `SchemaWorkflow`, `WORKFLOW_ON_EDIT`, the file's reader, `setup-write`, the designer's
  model and `workflow-edit`; a file carrying it is accepted and the key ignored. Its line in the
  canonical text stays at its default, so no workflow's version changes for it.

**Back office** (`packages/backoffice-host/plugin`)
- `workflow-tab.js` and its manifest entry; `workflow-send.js`, `workflow-send-unpublish.js`,
  `workflow-send-condition.js`, `workflow-send-model.js` and theirs; `approvals-active.js`
  condition (only the tab used it); `workflow-client.js` `pageApproval`, `sendForApproval`,
  `decide`, `requestInFull`; the Inbox's page request (`inbox-item.js`, `inbox-model.js`,
  `inbox-client.js`, `approvals-words.js` `asksFor`, `workflowTabHref`); `workflow-time.js`
  if nothing else uses it.
- New: `workflow-info.js`, the Info tab's section (artboard 35), and `approvals/covering/:key`.

**Protocol and tools**
- `remote-conformance`: the `approval-requests` check lists workspaces and asks no page.
- `docs/remote-protocol.md`, `docs/workflows.md`, `docs/operations.md`, the CLI reference.

**Tables**: stay (`664`); migration 152 deletes a page's rows. Columns nothing reads afterwards,
for story `619`: `approval_request.node_key`, `cultures`, `event_id`, `schedule`, `action`, and
the index `ix_approval_request_node`.

**Tests** (each moved to a workspace's request, or removed where it tests only a page's path)
- Removed, a page's path only: `approvals-remote.test.ts`, `approval-webhooks.test.ts` (its
  file check kept), `workflow-send.test.ts`; in `approvals.test.ts` every page request's test (the
  stages' rules are kept for workspaces in `workspace-requests.test.ts`, the graph's in
  `workflows.test.ts`); a page's request in `inbox.test.ts`, `inbox-model.test.ts`,
  `approvals-nobody.test.ts`, `approvals-cli.test.ts`, `view-as.test.ts`,
  `exchange-workflows.test.ts`, `read-only-group.test.ts`, `workspace-requests.test.ts`,
  `covered-in-main.test.ts`, `cli-tokens.test.ts`, `browser/workflow-section.browser.ts`.
- Moved to a workspace: two approvers, self-approval refused, comments always and on a
  send-back, in `workspace-requests.test.ts`.
- New: `page-requests-removed.test.ts` (the migration and `upgrade check`), and the route walk.
- `asBefore669` stays in the files that seed covered pages in Main.

## Implementation (2026-12-21)

- **Migration 152** `RemoveRequestsForOnePage` (`packages/data/src/schema/page-requests-removed.ts`,
  release 0.108.0): `pageRequestsOpen` lists each page's request waiting or scheduled, with its
  waiting stages by name; the migration throws `openPageRequestsRefusal` while there is one, and
  otherwise deletes every request with no workspace, its steps and history. It reads, so it is
  among the unplannable. Every test rewind undoes it (`undoPageRequestsRemoved`).
- **`crombolo upgrade check`** asks `pageRequestsOpen` whatever the workflows switch says; each of
  `perPageRequests` has `stages`, and the check exits 21 (blocked) while any is open.
- **Removed, by the list:** the engine's page path (`approvals.ts`, which keeps the stages' engine,
  the gate and a workspace's parts, and a new `coveringPage`), the routes in `approvals-api.ts` and
  `remote-approvals.ts`, the Inbox's page request, the schedule job's calls and both sweeps, the
  `ApprovalsGate` save and publish hooks, `ApprovalRepository`'s page reads, `perPageRequestsOpen`,
  `onEdit` (the reader, `setup-write`, scaffold, designer and `workflow-edit`; `on-edit` stays a
  known key, ignored, and its canonical line stays at its default), and the back-office files named.
- **The Info tab** (`workflow-info.js`, a `workspaceInfoApp` of weight 980, after *Workspace*) reads
  `approvals/covering/{page}` (Read on the page, inside the start nodes), which answers each
  covering workflow's stages with their groups by name, and `mayDesign`. Headed "Workflow:
  <name>", *Edit this workflow* in the header for whoever may change workflows, the graph from
  *Sent* to *Merged* inside a group labelled with its stages in words. It reloads when the
  designer saves.
- **Routes gone answer as nothing served there:** the back office's `404`; the remote protocol's,
  as an unknown path under the environment does (the test compares them).
  `covered-in-main.test.ts` walks both.
- **The tests** that sent a page through `asBefore669` send a workspace instead (`approvals.test.ts`
  keeps the stage rules, self-approval, comments, branches and the designer's restarts, now on a
  workspace; `inbox`, `approvals-nobody`, `view-as`, `approval-webhooks`, `approvals-remote`,
  `exchange-workflows`, `read-only-group`, `workspace-requests`, `cli-tokens`); `workflow-send.test.ts`
  went. `approvals-cli.test.ts` seeds a page's requests as a release before left them, for the upgrade
  check and the refusals; `page-requests-removed.test.ts` covers the migration.
- **Gone with the path, not in the list:** the e-mail to administrators about a page's request
  left with nobody to approve it (`sweepStalled` was a page's only), so `ApprovalStalled` is raised by
  nothing and stays in the catalog for story `619`. `asBefore669` now only leaves Main ungated, for
  tests seeding covered pages there.

Closed 2026-12-22. The Info tab was checked against artboard 35 from a browser screenshot. The
remote protocol's removed routes answer as any unknown path does (405), not a literal 404; the
back office's answer 404. The upgrade's refusal was tested on SQLite; Postgres runs in CI.
