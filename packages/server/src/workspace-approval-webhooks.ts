/**
 * Story 676: a workspace's request raises the approval webhooks a page's request did, once per
 * request rather than once per page: sent, a stage reached, approved, sent back, withdrawn, a
 * workflow skipped, merged without approval, merged at the last approval, and approved but held
 * or past its time, so ready to merge (story 787). Each names the workspace, its workflows and its pages. Facts only: never a note, a comment or a reason.
 */
import { normaliseUuid } from '@crombolo/core'
import { ContentEventRepository, type Db } from '@crombolo/data'

export const APPROVAL_SKIPPED = 'Crombolo.ApprovalSkipped'
export const PUBLISHED_WITHOUT_APPROVAL = 'Crombolo.PublishedWithoutApproval'
/** Story 787: approved by every workflow, and waiting for someone to merge it. */
export const APPROVAL_READY = 'Crombolo.ApprovalReady'

/** The events a workspace's request raises. */
export type WorkspaceApprovalEvent =
  | 'Crombolo.ApprovalSent'
  | 'Crombolo.ApprovalStageReached'
  | 'Crombolo.ApprovalApproved'
  | 'Crombolo.ApprovalSentBack'
  | 'Crombolo.ApprovalWithdrawn'
  | 'Crombolo.ApprovalFinished'
  | typeof APPROVAL_SKIPPED
  | typeof PUBLISHED_WITHOUT_APPROVAL
  | typeof APPROVAL_READY

/** What an approval webhook says of a workspace's request. */
export interface WorkspaceApprovalFacts {
  request: string
  workspace: { key: string; name: string }
  /** Every workflow its request runs, skipped ones included. */
  workflows: Array<{ alias: string; name: string }>
  /** The pages it makes, changes, publishes, takes down, moves or deletes. */
  pages: Array<{ key: string; name: string }>
  /** The workflow that took the step, where one did. */
  workflow?: { alias: string; name: string }
  stage?: { alias: string; name: string; groups: string[] }
  by?: { key: string; name: string }
  at: string
  /** When what it publishes goes live, where its sender chose a time. */
  publishAt?: string
  /** ApprovalReady: who held it; absent where its time had passed. */
  heldBy?: { key: string; name: string }
  /** ApprovalFinished: merged at the last approval or by hand after it, or with every workflow skipped. */
  outcome?: 'published'
}

/** The workspace's request as every event about it names it, before the step. */
export type WorkspaceApprovalAbout = Omit<
  WorkspaceApprovalFacts,
  'workflow' | 'stage' | 'by' | 'at' | 'heldBy' | 'outcome'
> & {
  /** The types of its pages, which narrow it as a page's type narrows a page's events. */
  contentTypeKeys: string[]
}

/** Writes one step to the outbox, on `db`, to go out once that commits. */
export async function recordWorkspaceApproval(
  db: Db,
  alias: WorkspaceApprovalEvent,
  about: WorkspaceApprovalAbout,
  step: Pick<WorkspaceApprovalFacts, 'workflow' | 'stage' | 'by' | 'heldBy' | 'outcome'> = {},
): Promise<void> {
  const { contentTypeKeys, ...said } = about
  const workspaceApproval: WorkspaceApprovalFacts = {
    ...said,
    ...(step.workflow ? { workflow: step.workflow } : {}),
    ...(step.stage ? { stage: step.stage } : {}),
    ...(step.by ? { by: { key: normaliseUuid(step.by.key), name: step.by.name } } : {}),
    at: new Date().toISOString(),
    ...(step.heldBy ? { heldBy: step.heldBy } : {}),
    ...(step.outcome ? { outcome: step.outcome } : {}),
  }
  await new ContentEventRepository(db).record({
    // The outbox's kind is 32 characters at most, one fewer than the event's own name makes.
    kind:
      alias === PUBLISHED_WITHOUT_APPROVAL
        ? 'approval:MergedWithoutApproval'
        : `approval:${alias.replace(/^Crombolo\.(Approval)?/, '')}`,
    entityType: 'WorkspaceRequest',
    entityKey: about.request,
    facts: {
      v: 1,
      webhook: { alias, key: about.request, contentTypeKeys, workspaceApproval },
    },
    actor: step.by
      ? { kind: 'user', name: step.by.name, userKey: normaliseUuid(step.by.key) }
      : { kind: 'system', name: 'System', userKey: null },
  })
}
