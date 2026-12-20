# 676 — What carries over to approvals per workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 664, 669

## Story

As someone relying on what approvals already do, I want webhooks, locked sites and the checks on a
workflow to work per workspace, so that nothing I set up stops when requests change shape.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Stories `229`, `240`, `441` and `598` were built on a request per page.

## Acceptance criteria

- [x] **Webhooks for approvals** (`441`) fire per workspace request, for sent, approved, sent
      back, withdrawn, skipped and merged without approval, each listing the workspace, its
      workflows and its pages. The per-page events fire only for requests left from before.
      `docs/webhooks.md` gives the new payloads and what changed.
- [x] **A locked site** (`598`) takes a change a workflow let through where it was made: the
      change carries which workflows approved or were skipped, and a staged change is not asked
      again for what they covered.
- [x] **A stage nobody can approve** (`229`) is checked as a workspace is sent, naming the stage,
      and reported by `crombolo workflows check`.
- [x] **The approvals commands** (`240`) take a workspace wherever they took a page; a page is
      accepted only for a request left from before.
- [x] **The MCP tools** (`643`) list the new commands, each with its verb decided.
- [x] `docs/workflows.md`, `docs/workspaces.md`, `docs/changes.md`, `docs/webhooks.md` and
      `docs/permissions.md` describe approvals per workspace throughout, with nothing left that
      describes a request per page as the way it works.
- [x] Tests on both databases for each of the four; release notes, with what an integration
      reading approval webhooks must change.

## Implementation notes

- **No migration.** Nothing new is stored: the facts are read as each step is taken, and the
  approvals a change carries are the `content_transfer_run.approvals` of story 664.
- **Webhooks** (`packages/server/src/workspace-approval-webhooks.ts`): `recordWorkspaceApproval`
  writes a step to the outbox as `{ alias, key: <request>, contentTypeKeys, workspaceApproval }`;
  `createWorkspaceRequests` (`workspace-requests.ts`) raises it where each step is taken —
  `send` (Skipped per workflow skipped, Sent, StageReached per first stage waiting), `decide`
  (Approved, or SentBack; StageReached for each stage newly waiting), `withdraw`, the merge at
  the last approval (Finished, `Outcome: merged`), `sendBackWhole` (SentBack, with no workflow
  when Main changed or the sender lost a right) and `mergeWithoutApproval`
  (MergedWithoutApproval). `aboutOf` names the request's workflows from its parts and
  `pagesHeld` its pages and their types from its merge plan and coverage, read before the merge.
  `webhooks.ts`: `WebhookFacts.workspaceApproval` and `contentTypeKeys`, the payload
  (`workspaceApprovalOf`), and narrowing in `subscribersFor` (by the workflow that acted, else
  any of the request's; by any of its pages' types). Two new events in `WEBHOOK_EVENTS`:
  `Crombolo.ApprovalSkipped` ("Approval Skipped") and `Crombolo.MergedWithoutApproval`
  ("Merged Without Approval"). The workspace routes are given `nudgeEvents`. A part's history
  raises nothing of a page's, as since 664.
- **A locked site** (`change-transfer.ts`): the bundle carries `approvals`
  (`ChangeBundleApproval` in `@crombolo/transfer`); `coveredIn` keeps as `covered` only the
  pages whose covering workflow is among them, by `covers`, which now answers each page's
  workflow (`coveredInMain` in `server.ts`, in place of `publishRefusals`). A staged change keeps
  them (`StagedChange.approvals`); the locked site's merge records them on its own change unless
  it was approved there (`node-operations.ts`).
- **A stage nobody can approve:** the send already refused it (664); `crombolo workflows check`
  (`commands/workflows/check.ts`) reads the site's workflow files and, from its database,
  `stagesNobodyCanApprove` and the requests waiting at each stage, pages' and workspaces'
  parts; exits 20 (`problems_found`). The Content status check counts workspaces beside pages.
  `stagesNobodyCanApprove` and `nobodyWords` are exported from `@crombolo/server`.
- **Commands:** `approvals withdraw` takes a workspace (`decide(..., 'withdraw')` in
  `support/approvals.ts`, the remote route `approvals/workspaces/{workspace}/withdraw`), falling
  back to a page as `approve` and `send-back` do; a page with no request is answered naming the
  workspace. `approvals list` prints workspaces first. Summaries and examples put the workspace
  first.
- **MCP:** `CONTENT_COMMANDS` (`workspace send`, `workspace withdraw`) join the Pages and media
  set. Verbs: `send`, `approve`, `send-back`, `mark` undoable, `withdraw` destructive (as 643
  had it), `workflows check` read only.
- **Tests:** `tests/approvals-per-workspace.test.ts` (webhooks end to end: sent, reached,
  approved, merged; sent back and withdrawn; skipped and merged without approval; narrowing; the
  rules alone; a locked site taking an approved and skipped change, and `covered` held to the
  workflows that let it through; the send refused naming the stage), on the database under test;
  `tests/workspace-requests-cli.test.ts` (`approvals withdraw` by workspace and a page refused,
  `workflows check`); `tests/mcp-tools.test.ts` (the set and the verbs).

### Decisions taken (maintainer away)

1. **The same event names, a new payload.** A workspace's steps raise the existing
   `Crombolo.Approval…` events with `Approval.Workspace`, `Workflows` and `Pages` in place of
   `Page` and `Action`; skipped and merged without approval are two new events. An integration
   keeps its subscriptions and changes what it reads.
2. **`ApprovalStageReached` and `ApprovalFinished` fire too,** beside the six the story names, so
   an integration that told approvers, or closed a ticket, keeps doing so. Finished says
   `merged`. `ApprovalStalled` stays a page's: the stalled sweep was never extended to parts.
3. **No note, comment, rejection note or reason** in any event, as 441 decided for comments.
4. **Narrowing:** by the workflow that took the step, else by any of the request's; by content
   type when any of its pages is of one named.
5. **A change merged without approval is trusted on a locked site** like one approved or
   skipped: the administrator's reason is recorded where it was made, and a serving site where
   nobody works could not decide it anyway.
6. **A workflow's `onChange` withdrawing or restarting a part raises nothing,** as a page's
   request withdrawn by a sync never did.
7. **`workflows check` reads the site folder,** as the other workflow commands do; with no
   database yet it says so and does not fail.
8. **`workspace send` and `workspace withdraw` join the Pages and media MCP set,** since a
   covered page can only reach Main through them; the rest of `workspace` stays in Everything.

### Words beyond the approved ones

- Event names: *Approval Skipped*, *Merged Without Approval*.
- Refusal: *Nothing is waiting for approval on "<page>": a workspace is sent for approval, so
  name the workspace.*
- Status check: *N workspace(s) and N page(s) wait there.*, *A workspace sent through it is
  refused.*
- Command line: `workflows check`'s summary and description, *N waiting there.*, *The site has
  no database yet, so who could approve is not known.*, *N workflow(s): every stage has someone
  who could approve it.*; the reworded summaries of `approvals approve|send-back|withdraw|list`.

