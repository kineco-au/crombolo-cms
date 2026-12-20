import { ApprovalRepository } from '@crombolo/data'
import { nobodyWords, stagesNobodyCanApprove } from '@crombolo/server'
import { BaseCommand } from '../../base.ts'
import { siteWorkflows, withSiteDb } from '../../support/workflows.ts'

/** Story 676: each workflow stage nobody could approve, as sending a workspace through it finds. */
export default class WorkflowsCheck extends BaseCommand {
  static override summary = 'name each workflow stage nobody could approve'
  static override description =
    "A stage whose groups are not on the site, or hold nobody enabled who could approve, refuses every workspace sent through it. Each is named with its groups and what waits there. Read from the site's database; exits 20 when there is one."
  static override examples = ['<%= config.bin %> workflows check']
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      { name: 'workflows', type: 'integer', description: 'the workflows checked' },
      {
        name: 'checked',
        type: 'boolean',
        description: 'false when the site has no database yet to say who could approve',
      },
      {
        name: 'stages',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'workflow', type: 'string' },
            { name: 'stage', type: 'string' },
            { name: 'name', type: 'string' },
            { name: 'groups', type: 'array', items: { type: 'object' } },
            { name: 'waiting', type: 'integer', description: 'requests waiting at it' },
            { name: 'says', type: 'string' },
          ],
        },
      },
    ],
    outcomes: ['problems_found'],
  } as const

  async run() {
    await this.parse(WorkflowsCheck)
    const { config, workflows } = await siteWorkflows()
    const found = await withSiteDb(config, async (db) => {
      const requests = new ApprovalRepository(db)
      const out = []
      for (const stage of await stagesNobodyCanApprove(db, workflows)) {
        let waiting = 0
        for (const request of [
          ...(await requests.waitingUnder(stage.workflowKey)),
          ...(await requests.waitingPartsUnder(stage.workflowKey)),
        ])
          if (
            (await requests.steps(request.id)).some(
              (s) => s.state === 'waiting' && s.stage === stage.stage,
            )
          )
            waiting++
        out.push({
          workflow: stage.workflow,
          stage: stage.stage,
          name: stage.stageName,
          groups: stage.groups.map((g) => ({ alias: g.alias, name: g.name ?? null })),
          waiting,
          says: nobodyWords(stage),
        })
      }
      return out
    })
    const stages = found ?? []
    for (const stage of stages)
      this.say(
        `  [error]  "${stage.workflow}": ${stage.says}${stage.waiting > 0 ? ` ${stage.waiting} waiting there.` : ''}`,
      )
    if (found === undefined)
      this.say('  The site has no database yet, so who could approve is not known.')
    else if (stages.length === 0)
      this.say(`  ${workflows.length} workflow(s): every stage has someone who could approve it.`)
    if (stages.length > 0) this.outcome = 'problems_found'
    return { workflows: workflows.length, checked: found !== undefined, stages }
  }
}
