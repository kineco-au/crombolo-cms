import { Args, Flags } from '@oclif/core'
import { profileFlags } from '../../../../support/remote.ts'
import {
  describePageAccess,
  pageAccessChangedFields,
  UserCommand,
  withUsers,
} from '../../../../support/users.ts'

/** What a user group may do on a page taken off it (story 166). */
export default class UsersGroupsAccessClear extends UserCommand {
  static override summary = 'take off a page what a user group may do there'
  static override description =
    'The page then goes by the nearest page above that sets it, or by what the group may do everywhere. A page below with permissions of its own keeps them.'
  static override examples = ['<%= config.bin %> users groups access clear writers /Home/News']
  static override args = {
    group: Args.string({ required: true, description: "the group's alias" }),
    page: Args.string({ required: true, description: 'the page: a path or a uuid' }),
  }
  static override flags = {
    'new-owner': Flags.string({
      summary: "who takes the open workspaces of the group's people the change takes rights from",
      helpValue: '<user>',
    }),
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
    ...profileFlags,
  }
  static override audit = {
    category: 'permission',
    action: 'Save',
    entityType: 'UserGroup',
  } as const
  static override access = 'site' as const
  static override section = 'users' as const
  static override adminOnly = true
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: pageAccessChangedFields,
    errors: ['not_found', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(UsersGroupsAccessClear)
    const dryRun = flags['dry-run']
    return withUsers(flags, async (site) => {
      const done = await site.setPageAccess(args.group, args.page, null, {
        dryRun,
        newOwner: flags['new-owner'],
      })
      this.noted(site, done.access.group.key, done.changed && !dryRun)
      for (const line of describePageAccess(done.access)) this.say(line)
      if (done.changed) this.say(`  before     ${done.was.join(', ') || 'nothing'}`)
      if (dryRun) this.say('\nNothing was changed (--dry-run).')
      else if (!done.changed) this.say('  Nothing was set on it: nothing changed.')
      return { ...done.access, was: done.was, changed: done.changed, dryRun }
    })
  }
}
