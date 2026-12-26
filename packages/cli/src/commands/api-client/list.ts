import { BaseCommand } from '../../base.ts'
import { profileFlags } from '../../support/remote.ts'
import { ago } from '../../support/undo.ts'
import { apiClientFields, withUsers } from '../../support/users.ts'

/** The API clients other systems sign in as (story 166). */
export default class ApiClientList extends BaseCommand {
  static override summary = 'the API clients, their groups and when each was last used'
  static override examples = ['<%= config.bin %> api-client list --profile production']
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override section = 'users' as const
  static override adminOnly = true
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      { name: 'items', type: 'array', items: { type: 'object', fields: apiClientFields } },
    ],
    errors: ['refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(ApiClientList)
    return withUsers(flags, async (site) => {
      const items = await site.apiClients()
      if (items.length === 0) this.say('There are no API clients.')
      for (const client of items) {
        this.say(
          [
            client.id,
            client.groups.join(', ') || 'no groups',
            client.lastUsed ? `last used ${ago(client.lastUsed)}` : 'never used',
            ...(client.enabled ? [] : ['disabled']),
          ].join('  '),
        )
        for (const use of client.usedFor) this.say(`  ${use}`)
      }
      return { items }
    })
  }
}
