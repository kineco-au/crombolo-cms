import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { needSwitch, type SwitchState, switchPath } from '../../support/workflows-switch.ts'
import { onSite, siteFlags, whereField } from '../../support/workspace-commands.ts'

/** Workflows turned on again, or one (story 687): they apply from now on. */
export default class WorkflowsOn extends BaseCommand {
  static override summary =
    'turn approval workflows on again, or one workflow; they apply from now on'
  static override examples = [
    '<%= config.bin %> workflows on',
    '<%= config.bin %> workflows on legalReview',
  ]
  static override args = {
    workflow: Args.string({ description: 'one workflow, by its alias or name; all when left out' }),
  }
  static override flags = { ...siteFlags }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'on', type: 'boolean' }],
    errors: ['usage', 'auth', 'not_found', 'refused', 'conflict'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkflowsOn)
    return onSite(this, flags, undefined, async (site) => {
      needSwitch(site)
      const done = await site.json<SwitchState>('POST', switchPath(args.workflow), { on: true })
      this.say(args.workflow ? `  turned on ${args.workflow}` : '  Workflows are on.')
      return { on: done.on }
    })
  }
}
