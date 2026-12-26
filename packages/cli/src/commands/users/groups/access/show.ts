import { Args } from '@oclif/core'
import { BaseCommand } from '../../../../base.ts'
import { profileFlags } from '../../../../support/remote.ts'
import { describePageAccess, pageAccessFields, withUsers } from '../../../../support/users.ts'

/** What a user group may do on a page, and where that is set (story 166). */
export default class UsersGroupsAccessShow extends BaseCommand {
  static override summary = 'what a user group may do on a page, and where that is set'
  static override examples = ['<%= config.bin %> users groups access show writers /Home/News']
  static override args = {
    group: Args.string({ required: true, description: "the group's alias" }),
    page: Args.string({ required: true, description: 'the page: a path or a uuid' }),
  }
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override section = 'users' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: pageAccessFields,
    errors: ['not_found', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(UsersGroupsAccessShow)
    return withUsers(flags, async (site) => {
      const access = await site.pageAccess(args.group, args.page)
      for (const line of describePageAccess(access)) this.say(line)
      return access
    })
  }
}
