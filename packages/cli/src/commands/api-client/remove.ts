import { Args, Flags } from '@oclif/core'
import { profileFlags } from '../../support/remote.ts'
import { apiClientFields, UserCommand, withUsers } from '../../support/users.ts'

/** An API client's id and secret removed (story 166). */
export default class ApiClientRemove extends UserCommand {
  static override summary = 'remove an API client: it can no longer sign in'
  static override description =
    "Its account is disabled when this was its only client, and stays for the audit log. A client the site's settings use is not removed."
  static override examples = ['<%= config.bin %> api-client remove stock-feed']
  static override args = {
    id: Args.string({ required: true, description: 'its id, as `api-client list` shows it' }),
  }
  static override flags = {
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
    ...profileFlags,
  }
  static override audit = {
    category: 'user',
    action: 'DeleteClientCredentials',
    entityType: 'User',
  } as const
  static override access = 'site' as const
  static override section = 'users' as const
  static override adminOnly = true
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      ...apiClientFields,
      { name: 'accountDisabled', type: 'boolean' },
      { name: 'dryRun', type: 'boolean' },
    ],
    errors: ['not_found', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ApiClientRemove)
    const dryRun = flags['dry-run']
    return withUsers(flags, async (site) => {
      const { client, accountDisabled } = await site.removeApiClient(args.id, dryRun)
      this.auditedElsewhere = true
      this.say(`  ${dryRun ? 'would remove' : 'removed'} ${client.id}`)
      if (accountDisabled)
        this.say(
          `  its account, ${client.name}, ${dryRun ? 'would be' : 'is'} disabled, and stays for the audit log`,
        )
      if (dryRun) this.say('\nNothing was changed (--dry-run).')
      return { ...client, accountDisabled, dryRun }
    })
  }
}
