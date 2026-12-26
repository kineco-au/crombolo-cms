/**
 * Story 675: who takes part in a workspace's comments without working in it: everyone who can
 * decide any stage of a workflow its latest request went to, from when it is sent until it
 * merges or is discarded, after it is sent back too. docs/comments.md, "Who may do what".
 */
import type { Principal } from '@crombolo/api-management/domain'
import { normaliseUuid } from '@crombolo/core'
import {
  ApprovalRepository,
  type Db,
  requestOpen,
  type Workspace,
  type WorkspaceRequest,
  WorkspaceRequestRepository,
} from '@crombolo/data'

export async function approverIn(
  db: Db,
  workspace: Workspace,
  principal: Principal,
): Promise<boolean> {
  if (workspace.state !== 'open' || principal.ci) return false
  const [latest] = await new WorkspaceRequestRepository(db).forWorkspace(workspace.id, 1)
  return latest !== undefined && inProgress(latest) && decidesIn(db, latest, principal)
}

/** Whether someone can decide any stage of a workflow a request went to. */
async function decidesIn(
  db: Db,
  request: WorkspaceRequest,
  principal: Principal,
): Promise<boolean> {
  const mine = new Set(principal.groups.map((g) => g.alias))
  if (mine.size === 0) return false
  const parts = await new ApprovalRepository(db).ofWorkspaceRequest(request.id)
  return parts.some((part) =>
    part.workflow.stages.some((stage) => stage.approvers.some((alias) => mine.has(alias))),
  )
}

/**
 * Story 849: whether someone sent a workspace since published, or could decide a stage of the
 * request it was published by, so reads what was said of its rejections.
 */
export async function tookPart(
  db: Db,
  workspace: Workspace,
  principal: Principal,
): Promise<boolean> {
  if (principal.ci) return false
  const [latest] = await new WorkspaceRequestRepository(db).forWorkspace(workspace.id, 1)
  if (!latest) return false
  return normaliseUuid(principal.id) === latest.sentBy || decidesIn(db, latest, principal)
}

/**
 * Story 693: whether a workspace is in progress under a workflow, waiting, approved or sent back, so an
 * administrator may open it read only from the workflow's page, as its approvers look round.
 */
export async function inAWorkflow(db: Db, workspace: Workspace): Promise<boolean> {
  if (workspace.state !== 'open') return false
  const [latest] = await new WorkspaceRequestRepository(db).forWorkspace(workspace.id, 1)
  return latest !== undefined && inProgress(latest)
}

/** Waiting for approval, approved and not merged, or sent back. */
const inProgress = (latest: WorkspaceRequest) => requestOpen(latest) || latest.state === 'sent-back'
