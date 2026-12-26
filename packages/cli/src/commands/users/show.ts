import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { profileFlags } from '../../support/remote.ts'
import { withUsers } from '../../support/users.ts'
import { USER_ROW_FIELDS, userRow } from './list.ts'

/** One back-office user (story 577), here or with --profile on a hosted site. */
export default class UsersShow extends BaseCommand {
  static override summary = 'one back-office user: their groups, state and last sign-in'
  static override examples = [
    '<%= config.bin %> users show ana@example.com',
    '<%= config.bin %> users show ana --profile production',
  ]
  static override args = {
    user: Args.string({
      required: true,
      description: 'their e-mail address, username, @handle or key',
    }),
  }
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override section = 'users' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: USER_ROW_FIELDS,
    errors: ['not_found', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(UsersShow)
    return withUsers(flags, async (site) => {
      const user = userRow(await site.find(args.user))
      this.say(`${user.name} <${user.email || user.userName}>`)
      this.say(`  key        ${user.id}`)
      this.say(`  username   ${user.userName}`)
      if (user.handle) this.say(`  handle     @${user.handle}`)
      if (user.kind === 'Api') this.say('  kind       an API client')
      this.say(`  state      ${user.state}`)
      this.say(`  groups     ${user.groups.join(', ') || 'none'}`)
      this.say(`  signed in  ${user.lastLoginDate ?? 'never'}`)
      if (user.failedLoginAttempts > 0)
        this.say(`  failed     ${user.failedLoginAttempts} sign-ins since the last that worked`)
      return user
    })
  }
}
