import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { jobTimeoutFlag } from '../../support/change-jobs.ts'
import { releaseArg, releaseFlags, releaseNamed } from '../../support/releases.ts'
import {
  goesFields,
  onSite,
  publishWorkspaces,
  scheduledFields,
  whereField,
} from '../../support/workspace-commands.ts'
import { timeAsked } from '../../support/workspace-requests.ts'

export default class ReleasePublish extends BaseCommand {
  static override summary =
    'publish a release, all of it or none: a dry run says what it would do and runs the checks'
  static override description =
    'By whoever may publish every workspace in it, once each is approved or needs no approval and no conflict is left. It is one change. --at schedules it: all of it goes live then as you, and its workspaces take no change while it waits. Given again, it is the new time.'
  static override examples = [
    '<%= config.bin %> release publish "January launch" --dry-run',
    '<%= config.bin %> release publish "January launch" --yes',
    '<%= config.bin %> release publish "January launch" --at 2027-03-01T09:00:00Z --yes',
  ]
  static override args = { release: releaseArg }
  static override flags = {
    accept: acceptFlag,
    ...releaseFlags,
    ...jobTimeoutFlag,
    'dry-run': Flags.boolean({ summary: 'say what it would do, changing nothing' }),
    yes: Flags.boolean({ summary: 'publish, rather than only saying what would' }),
    at: Flags.string({
      summary: 'schedule it for this time instead, as an ISO date and time',
      helpValue: '<time>',
    }),
    'accept-lossy': Flags.string({
      summary: 'a change that loses data, removes or renames, by its id or kind; repeatable',
      multiple: true,
      helpValue: '<item>',
    }),
    settle: Flags.string({
      summary:
        'with --at: settle a conflict with one scheduled before it, by its id, or all=mine|theirs; repeatable',
      multiple: true,
      helpValue: '<conflict>=mine|theirs',
      dependsOn: ['at'],
    }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      whereField,
      {
        name: 'release',
        type: 'object',
        fields: [
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string' },
        ],
      },
      { name: 'published', type: 'boolean' },
      { name: 'blockers', type: 'array', items: { type: 'string' } },
      { name: 'changeId', type: 'string', nullable: true },
      {
        name: 'goesLiveAt',
        type: 'string',
        nullable: true,
        description: 'with --at: when it goes live, or would',
      },
      ...goesFields,
      ...scheduledFields,
      {
        name: 'warnings',
        type: 'array',
        items: { type: 'string' },
        description: 'the names pages could not have, and what they are called',
      },
      {
        name: 'nothingToDo',
        type: 'boolean',
        description: 'there when it changes nothing in Main',
      },
    ],
    outcomes: ['conflicts_found', 'lossy_unaccepted'],
    errors: [
      'usage',
      'auth',
      'not_found',
      'refused',
      'conflict',
      'confirmation_required',
      'timeout',
      'unavailable',
    ],
  } as const

  async run() {
    const { args, flags } = await this.parse(ReleasePublish)
    const at = flags.at === undefined ? undefined : timeAsked(flags.at)
    return onSite(this, flags, undefined, async (site) => {
      const { key, name } = await releaseNamed(site, args.release, { toManage: true })
      const { outcome, changedNothing, ...published } = await publishWorkspaces(
        this,
        site,
        [],
        flags,
        at,
        key,
      )
      if (outcome) this.outcome = outcome
      if (changedNothing) this.changedNothing = true
      return { release: { key, name }, ...published }
    })
  }
}
