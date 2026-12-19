# 664 — A workspace is sent for approval as one request

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** XL · **Release:** 1.0
**Depends on:** 650, 656

## Story

As an approver, I want a workspace to reach me as one request, decided whole and merged by the last
approval, so that I approve the work as it was made and nothing waits in Main as a draft.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Today a merge saves each covered page in Main as a draft and sends its publish for approval once
the merge commits, page by page (`docs/workflows.md`, `docs/workspaces.md`, "Merging"). This story
is the model the rest of `665`–`676` stand on: the request, its states and its decisions, with no
new screen. Until `668` and `666` it is driven from the command line and the remote protocol.

## Decisions

- **Which workflows:** every workflow that covers anything in the workspace runs, side by side,
  each with its own stages. Coverage is found from the pages the workspace publishes, takes down,
  moves, deletes or changes, by the rules a page uses today (`673` adds kinds).
- **Whole or nothing:** it merges when every covering workflow has approved or been skipped
  (`671`); any one sending it back sends all of it back, to its owner.
- **Main may move:** nothing in Main is held. The merge is rehearsed again as the last approval
  comes, and a new conflict or finding sends the workspace back naming it.
- **A workspace no workflow covers** merges as it does now.

Taken 2026-12-19, planning this story:

- **Stored as a parent and its workflows.** A new `workspace_request` row per send holds the
  workspace, sender, note, time, state and outcome; under it one `approval_request` per covering
  workflow, linked by `workspace_request_id` with no `node_key`, so stages and history reuse
  `approval_step`, `approval_history` and the code that decides a step.
- **Read only by the existing read-only mode.** The workspace stays `open`, so preview, looking
  round and comments keep working; sending sets the flag a staged change uses, and withdrawing or
  sending back clears it. A banner says why it is read only and links to the request (`668`).
- **A time publishes later, it does not delay the merge.** The last approval merges at once; the
  pages it publishes or takes down land in Main as drafts scheduled for that time through the
  existing page schedules (story `029`). Changes that are not pages go live at the merge.

Taken 2026-12-19, after building: a covered workspace is not merged directly; it is sent for
approval.

Approved 2026-12-19, after building: the new refusals, outcomes, notifications, history entries
and command-line text as built, with one change: a change to a workspace waiting for approval is
refused with the banner's own line, "Waiting for approval, so it can't be changed." (`668`).
Also approved: read only is worked out from a waiting request rather than stored as a flag, and
who approved a merged change is kept in a new `content_transfer_run.approvals` column.

## Acceptance criteria

- [x] A request names a workspace, not a page: a migration adds what that needs, undone in every
      test rewind, on SQLite and Postgres. Per-page requests already there are left as they are
      (`669`).
- [x] Sending rehearses the merge: a conflict or a finding not accepted refuses it, naming what to
      settle, in the words a merge uses.
- [x] Once sent the workspace is read only to everyone, by every route that writes to it, until it
      is decided, withdrawn by its sender, or sent back. Withdrawing reopens it as it was.
- [x] Each covering workflow runs its own stages; a stage's `required`, `selfApproval` and
      `sendBack` hold as they do per page. A stage sending back to an earlier stage keeps the
      workspace read only; sending back to the editor reopens it with the approver's note.
- [x] The last approval rehearses the merge again and merges; publishes and take-downs happen in
      that merge, through Main's writes. Nothing is left in Main as a draft.
- [x] A time on the request schedules each publish and take-down the merge makes, through the page
      schedules of story `029`; the merge itself happens at the last approval.
- [x] A workspace a workflow covers is not merged directly, by any merge route or command:
      it is refused, *A workflow covers this workspace: send it for approval.*, and its view's
      `mayMerge` is false. The last approval's merge goes through; a staged change applied as
      it came is not asked.
- [x] Every decision is audited, and the change the merge makes records each workflow and who
      approved it.
- [x] Commands: `crombolo workspace send <workspace> [--note] [--at]`, `crombolo workspace
      withdraw <workspace>`, `crombolo approvals approve|send-back <workspace> [--workflow]
      [--note]`, and `crombolo approvals list` showing workspace requests. Each has a route in the
      remote protocol, documented in `docs/remote-protocol.md`.
- [x] Tests on both databases: two workflows side by side, one sending back; read only while sent;
      withdraw; Main changing under a waiting request; a time on the request publishing later.
- [x] `docs/workflows.md` and `docs/workspaces.md` describe the request; release notes.

## Implementation notes

- **Migration 141 `AddWorkspaceRequests`** (`packages/data/src/schema/workspace-requests.ts`,
  release 0.106.0): the `workspace_request` table (workspace, sender, note, `publish_at`,
  accepted findings, state `waiting|merged|sent-back|withdrawn`, outcome, the merge's change key,
  times); `approval_request.node_key` made optional (SQLite rebuilds the table) and
  `workspace_request_id` added; `content_transfer_run.approvals`, who approved a merged change.
  `undoWorkspaceRequests` / `WORKSPACE_REQUESTS_REWIND` in `tests/support/db.ts` undo it in every
  rewind, the integration one included.
- **Coverage** is one exported function, `workspaceCoverage(db, workspace, plan, workflows?)` in
  `packages/server/src/workspace-requests.ts`, returning `{ workflows: [{ workflow, version, items }],
  uncovered }`, each item `{ kind, key, name, does }`. Pages only until 673.
- **The service** (`createWorkspaceRequests`, same file) sends, withdraws, decides and lists;
  the approval engine (`approvals.ts`) gained `startWorkspace`, `ofWorkspace`,
  `decideWorkspacePart` and `endWorkspace`, reusing its stage rules, notifications and audit.
  A part has `node_key` null (`''` in memory) and is left out of every page list, webhooks, a
  workflow's `onChange` and the stalled sweep; deciding one as a page is refused.
- **Read only:** not written into `staged_changes`; a waiting request makes `Workspace.sent` and
  `stagedReadOnly` true where the workspace is read (`WorkspaceRepository`), so it clears itself
  when the request ends. The workspace routes refuse every write while sent (`sentRefuses`),
  except looking, sharing, copying out, renaming and the request's own routes; the Management
  API's scope, the CLI's `--workspace` and remote staging refuse it too.
- **The merge on approval** runs `WorkspaceMerging.run` as the sender with `approved`, so no
  publish is sent for approval again; with a time, `runWorkspaceMerge`'s `publishAt` turns each
  page's publish and take-down into a page schedule entry.
- **Routes:** `POST workspaces/{key}/send|withdraw`, `GET workspaces/{key}/request` (back office
  and remote), `POST approvals/workspaces/{workspace}/approve|send-back` and `workspaces` in
  `GET approvals` (remote, capability `workspace-approvals`).
- **A covered workspace not merged** (`coveredByWorkflow` in `workspaces.ts`): asked by the
  merge routes (`mergeNow`, one or several), the merge preview (`covered`, `mayMerge`, the line
  in `refusals`), a workspace's view and the list. A staged change still read only (applied as
  it came) is not asked, and `changes apply` (`change-transfer.ts`) merges a staged change by
  its own path; one opened to work in is asked. Publishing a page in one's own workspace
  (`mergeOwnPage`, story 380) is not a workspace merge and still goes through its workflow.
  Sending, withdrawing and deciding are allowed where content is locked for a staged change,
  as its merge is.
- **Tests:** `tests/workspace-requests.test.ts`, `tests/workspace-requests-cli.test.ts`.
