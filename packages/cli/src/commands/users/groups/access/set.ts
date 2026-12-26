import { Args, Flags } from '@oclif/core'
import { profileFlags } from '../../../../support/remote.ts'
import {
  describePageAccess,
  pageAccessChangedFields,
  UserCommand,
  withUsers,
} from '../../../../support/users.ts'

/** The whole of what a user group may do on a page and those below it (story 166). */
export default class UsersGroupsAccessSet extends UserCommand {
  static override summary = 'set what a user group may do on a page and those below it'
  static override description = [
    'It takes the whole list, in place of what the group may do elsewhere and of anything set on the page before. `--permission none` allows nothing there.',
    'A page below with permissions of its own keeps them. Someone in several groups may do what any of them allows. `users groups permissions` lists the permissions.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> users groups access set writers /Home/News --permission pages:read --permission pages:update',
    '<%= config.bin %> users groups access set writers /Home/Legal --permission none',
  ]
  static override args = {
    group: Args.string({ required: true, description: "the group's alias" }),
    page: Args.string({ required: true, description: 'the page: a path or a uuid' }),
  }
  static override flags = {
    permission: Flags.string({
      required: true,
      summary: 'a permission it has there, such as pages:update; none for nothing',
      helpValue: '<permission>',
      multiple: true,
    }),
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
    const { args, flags } = await this.parse(UsersGroupsAccessSet)
    const dryRun = flags['dry-run']
    return withUsers(flags, async (site) => {
      const done = await site.setPageAccess(args.group, args.page, flags.permission, {
        dryRun,
        newOwner: flags['new-owner'],
      })
      this.noted(site, done.access.group.key, done.changed && !dryRun)
      for (const line of describePageAccess(done.access)) this.say(line)
      if (done.changed) this.say(`  before     ${done.was.join(', ') || 'nothing'}`)
      if (dryRun) this.say('\nNothing was changed (--dry-run).')
      else if (!done.changed) this.say('  It is already so: nothing changed.')
      return { ...done.access, was: done.was, changed: done.changed, dryRun }
    })
  }
}
