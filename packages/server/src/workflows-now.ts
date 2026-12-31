/** What waits on each of a site's workflows, and the stages nobody could approve (stories 676, 1256). */
import type { SchemaWorkflow } from '@crombolo/core'
import { ApprovalRepository, type Db } from '@crombolo/data'
import { nobodyWords, stagesNobodyCanApprove } from './approvals.ts'

export interface StageWithNobody {
  workflow: string
  stage: string
  name: string
  groups: Array<{ alias: string; name: string | null }>
  /** Requests waiting at it. */
  waiting: number
  says: string
}

export interface WorkflowsNow {
  /** How many requests wait on each workflow, by its alias. */
  waiting: Record<string, number>
  stages: StageWithNobody[]
}

export async function workflowsNow(
  db: Db,
  workflows: readonly SchemaWorkflow[],
): Promise<WorkflowsNow> {
  const requests = new ApprovalRepository(db)
  const waiting: Record<string, number> = {}
  const at = new Map<string, number>()
  for (const { alias, key } of workflows) {
    const parts = await requests.waitingPartsUnder(key ?? alias)
    waiting[alias] = parts.length
    for (const { id } of parts)
      for (const stage of new Set(
        (await requests.steps(id)).filter((s) => s.state === 'waiting').map((s) => s.stage),
      ))
        at.set(`${key ?? alias}/${stage}`, (at.get(`${key ?? alias}/${stage}`) ?? 0) + 1)
  }
  const stages = (await stagesNobodyCanApprove(db, workflows)).map((stage) => ({
    workflow: stage.workflow,
    stage: stage.stage,
    name: stage.stageName,
    groups: stage.groups.map((g) => ({ alias: g.alias, name: g.name ?? null })),
    waiting: at.get(`${stage.workflowKey}/${stage.stage}`) ?? 0,
    says: nobodyWords(stage),
  }))
  return { waiting, stages }
}
