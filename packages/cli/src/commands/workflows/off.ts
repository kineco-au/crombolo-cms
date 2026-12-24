import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  needSwitch,
  refuseUndecided,
  type SwitchState,
  sayTurnedOff,
  switchPath,
  type TurnedOff,
  type Waiting,
} from '../../support/workflows-switch.ts'
import { onSite, siteFlags, whereField } from '../../support/workspace-commands.ts'

/** Workflows turned off, for the whole site or one (story 687), each waiting workspace decided. */
export default class WorkflowsOff extends BaseCommand {
  static override summary =
    'turn approval workflows off, or one workflow; each workspace waiting on them is accepted or rejected'
  static override examples = [
    '<%= config.bin %> workflows off --accept "Spring campaign" --reject "Gift cards" --keep',
    '<%= config.bin %> workflows off legalReview --accept "Menu photos"',
  ]
  static override args = {
    workflow: Args.string({ description: 'one workflow, by its alias or name; all when left out' }),
  }
  static override flags = {
    ...siteFlags,
    accept: Flags.string({
      summary: 'a workspace waiting on them, published without their approval; repeatable',
      multiple: true,
      helpValue: '<workspace>',
    }),
    reject: Flags.string({
      summary: 'a workspace waiting on them, sent back; repeatable',
      multiple: true,
      helpValue: '<workspace>',
    }),
    keep: Flags.boolean({
      summary: 'all of them: the workflow configuration stays, for when they are turned on again',
      exclusive: ['remove'],
    }),
    remove: Flags.boolean({
      summary: 'all of them: the workflow configuration is removed',
      exclusive: ['keep'],
    }),
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'on', type: 'boolean' },
      { name: 'published', type: 'array', items: { type: 'string' } },
      { name: 'sentBack', type: 'array', items: { type: 'string' } },
      { name: 'carriedOn', type: 'array', items: { type: 'string' } },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'conflict'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkflowsOff)
    if (args.workflow && (flags.keep || flags.remove))
      this.fail('usage', '--keep and --remove are for turning all of them off.')
    if (!args.workflow && !flags.keep && !flags.remove)
      this.fail(
        'usage',
        'Choose whether to keep the workflow configuration or remove it.',
        '--keep or --remove',
      )
    const accept = flags.accept ?? []
    const reject = flags.reject ?? []
    return onSite(this, flags, undefined, async (site) => {
      needSwitch(site)
      const path = switchPath(args.workflow)
      const now = await site.json<SwitchState & { waiting: Waiting[] }>('GET', path)
      refuseUndecided(now.waiting, accept, reject)
      const done = await site.json<TurnedOff>('POST', path, {
        on: false,
        accept,
        reject,
        ...(args.workflow ? {} : { configuration: flags.remove ? 'remove' : 'keep' }),
      })
      sayTurnedOff(this, done)
      this.say(args.workflow ? `  turned off ${args.workflow}` : '  Workflows are off.')
      return {
        on: done.on,
        published: done.published,
        sentBack: done.sentBack,
        carriedOn: done.carriedOn,
      }
    })
  }
}
