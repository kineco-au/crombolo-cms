import { USER_STATES } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { page, pageFlags, pagination } from '../../support/flags.ts'
import { profileFlags } from '../../support/remote.ts'
import { handleField, type UserSummary, withUsers } from '../../support/users.ts'

/** A user as `users list` and `users show` print them, the same locally and remotely. */
export function userRow(user: UserSummary) {
  return {
    id: user.key,
    name: user.name,
    email: user.email,
    userName: user.userName,
    handle: user.handle,
    kind: user.kind,
    state: user.state,
    groups: user.groups,
    failedLoginAttempts: user.failedLoginAttempts,
    lastLoginDate: user.lastSignIn,
  }
}

export const USER_ROW_FIELDS = [
  { name: 'id', type: 'string' },
  { name: 'name', type: 'string' },
  { name: 'email', type: 'string' },
  { name: 'userName', type: 'string' },
  handleField,
  { name: 'kind', type: 'string', enum: ['Default', 'Api'] },
  { name: 'state', type: 'string' },
  { name: 'groups', type: 'array', items: { type: 'string' } },
  { name: 'failedLoginAttempts', type: 'integer' },
  { name: 'lastLoginDate', type: 'string', nullable: true },
] as const

export default class UsersList extends BaseCommand {
  static override summary = 'the back-office users: who, their groups, their state and last sign-in'
  static override examples = [
    '<%= config.bin %> users list --group editor',
    '<%= config.bin %> users list --state LockedOut --profile production',
  ]
  static override flags = {
    group: Flags.string({ summary: 'only the members of this group', helpValue: '<alias>' }),
    find: Flags.string({
      summary: 'only those whose name, username or handle holds this',
      helpValue: '<text>',
    }),
    state: Flags.string({
      summary: 'only those in this state',
      options: [...USER_STATES],
      multiple: true,
    }),
    ...pageFlags(50),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'users' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'unbounded',
    pagination,
    fieldsArg: '--fields',
    outputFields: USER_ROW_FIELDS,
    errors: ['not_found', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(UsersList)
    return withUsers(flags, async (site) => {
      const found = await site.list({
        group: flags.group,
        search: flags.find,
        states: flags.state ?? [],
        skip: flags.offset,
        take: flags.limit,
      })
      const items = found.items.map(userRow)
      if (items.length === 0) this.say('No users.')
      for (const user of items)
        this.say(
          `  ${user.state.padEnd(9)} ${user.name} <${user.email || user.userName}>${user.handle ? `  @${user.handle}` : ''}  ${user.groups.join(', ') || 'no groups'}` +
            `${user.lastLoginDate ? `  last in ${user.lastLoginDate}` : '  never signed in'}`,
        )
      if (flags.offset + items.length < found.total)
        this.say(
          `  … ${found.total - flags.offset - items.length} more: --offset ${flags.offset + items.length}`,
        )
      return page(items, found.total, flags)
    })
  }
}
