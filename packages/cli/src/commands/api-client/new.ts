import { Args, Flags } from '@oclif/core'
import { profileFlags } from '../../support/remote.ts'
import { apiClientFields, UserCommand, withUsers } from '../../support/users.ts'

/** A new API client, with an account of its own (story 166). */
export default class ApiClientNew extends UserCommand {
  static override summary = 'make an API client, and print its secret once'
  static override description =
    'It signs in as an account of its own, which can do what its groups allow. The secret is alone on stdout, and is not kept: `api-client rotate` gives another.'
  static override examples = ['<%= config.bin %> api-client new stock-feed --group editor']
  static override args = {
    id: Args.string({
      required: true,
      description: 'its id; crombolo-back-office- is put before it when it is not there',
    }),
  }
  static override flags = {
    group: Flags.string({
      required: true,
      summary: 'a user group it is in, by alias',
      helpValue: '<alias>',
      multiple: true,
    }),
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
    ...profileFlags,
  }
  static override audit = {
    category: 'user',
    action: 'AddClientCredentials',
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
      { name: 'secret', type: 'string', nullable: true, description: 'null with --dry-run' },
      { name: 'dryRun', type: 'boolean' },
    ],
    errors: ['usage', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ApiClientNew)
    const dryRun = flags['dry-run']
    return withUsers(flags, async (site) => {
      const { client, secret } = await site.newApiClient(
        { id: args.id, groups: flags.group },
        dryRun,
      )
      this.auditedElsewhere = true
      const words = secret ? this.progress : this.say
      words(`  ${dryRun ? 'would make' : 'made'} ${client.id}, in ${client.groups.join(', ')}`)
      if (dryRun) words('\nNothing was changed (--dry-run).')
      if (secret) {
        words('  Its secret, shown once:')
        this.say(secret)
      }
      return { ...client, secret, dryRun }
    })
  }
}
