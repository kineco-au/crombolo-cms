import { WORKFLOW_KIND_WORDS } from '@crombolo/core'
import { BaseCommand } from '../../base.ts'
import { thereFlags } from '../../support/site-flags.ts'
import { openRequests, siteWorkflows } from '../../support/workflows.ts'

/** The site's approval workflows (story 251). */
export default class WorkflowsList extends BaseCommand {
  static override summary = "the site's approval workflows"
  static override examples = ['<%= config.bin %> workflows list']
  static override flags = { ...thereFlags }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      {
        name: 'items',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'alias', type: 'string' },
            { name: 'name', type: 'string' },
            { name: 'contentTypes', type: 'array', items: { type: 'string' } },
            { name: 'branches', type: 'array', items: { type: 'string' } },
            { name: 'kinds', type: 'array', items: { type: 'string' } },
            { name: 'stages', type: 'integer' },
            { name: 'on', type: 'boolean' },
            { name: 'waiting', type: 'integer', nullable: true },
          ],
        },
      },
    ],
  } as const

  async run() {
    const { flags } = await this.parse(WorkflowsList)
    const { config, workflows } = await siteWorkflows(flags)
    const items = []
    const there = await config.there?.workflows()
    for (const workflow of workflows) {
      const waiting =
        (there ? there.waiting[workflow.alias] : await openRequests(config, workflow)) ?? null
      items.push({
        alias: workflow.alias,
        name: workflow.name,
        contentTypes: workflow.appliesTo.contentTypes,
        branches: workflow.appliesTo.branches,
        kinds: workflow.appliesTo.kinds ?? [],
        stages: workflow.stages.length,
        on: workflow.enabled !== false,
        waiting,
      })
      const covers =
        [
          ...workflow.appliesTo.contentTypes,
          ...workflow.appliesTo.branches,
          ...(workflow.appliesTo.kinds ?? []).map((k) => WORKFLOW_KIND_WORDS[k]),
        ].join(', ') || 'nothing yet'
      this.say(
        `  ${workflow.alias.padEnd(24)} ${workflow.name.padEnd(28)} ${workflow.stages.length} stage(s), for ${covers}${waiting ? `, ${waiting} waiting` : ''}${workflow.enabled === false ? ', off' : ''}`,
      )
    }
    if (items.length === 0) this.say('No approval workflows. `crombolo workflows new` adds one.')
    return { items }
  }
}
