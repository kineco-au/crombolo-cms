import { Flags } from '@oclif/core'
import { CliError } from '../../errors.ts'
import { hostedOrHere } from '../../profiles/choose.ts'
import { profileFlags } from '../../support/remote.ts'
import { siteConfig } from '../../support/site.ts'
import { UserCommand, withUsers } from '../../support/users.ts'

/** A new secret for an API client (stories 034, 166). */
export default class ApiClientRotate extends UserCommand {
  static override summary = 'issue a new secret for an API client, and print it once'
  static override description =
    'The secret is alone on stdout. The old one stops working at once, or after --old-stops. For the client CROMBOLO_API_CLIENT_ID names, put the new one in CROMBOLO_API_CLIENT_SECRET: a start keeps the client it finds, so it never sets the secret back.'
  static override examples = [
    '<%= config.bin %> api-client rotate --old-stops day',
    '<%= config.bin %> api-client rotate --client stock-feed --profile production',
  ]
  static override flags = {
    client: Flags.string({
      summary: 'the client id; here, CROMBOLO_API_CLIENT_ID when not given',
      helpValue: '<id>',
    }),
    'old-stops': Flags.string({
      summary: 'when the old secret stops working, so whatever uses it can move with no gap',
      options: ['now', 'day', 'week'],
      default: 'now',
    }),
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
    ...profileFlags,
  }
  static override audit = {
    category: 'user',
    action: 'RotateClientSecret',
    entityType: 'User',
  } as const
  static override access = 'site' as const
  static override section = 'users' as const
  static override adminOnly = true
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'client', type: 'string' },
      { name: 'secret', type: 'string', nullable: true, description: 'null with --dry-run' },
      {
        name: 'oldSecretUntil',
        type: 'string',
        nullable: true,
        description: 'when the old secret stops; null for at once',
      },
      { name: 'dryRun', type: 'boolean' },
    ],
    errors: ['usage', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(ApiClientRotate)
    const hosted = hostedOrHere(flags) !== undefined
    const configured = hosted ? undefined : (await siteConfig()).apiClient?.id
    const id = flags.client ?? configured
    if (!id)
      throw new CliError('usage', 'Which API client?', {
        hint: hosted ? 'Pass --client <id>.' : 'Pass --client <id>, or set CROMBOLO_API_CLIENT_ID.',
      })
    const dryRun = flags['dry-run']
    return withUsers(flags, async (site) => {
      const { client, secret } = await site.rotateApiClient(id, {
        oldStops: flags['old-stops'],
        dryRun,
      })
      this.auditedElsewhere = true
      const until = client.oldSecretUntil
      const words = secret ? this.progress : this.say
      words(
        `  ${dryRun ? 'would rotate' : 'rotated'}  ${client.id}; the old secret ${until ? `works until ${until}` : dryRun ? 'would stop at once' : 'has stopped'}`,
      )
      if (dryRun) words('\nNothing was changed (--dry-run).')
      if (secret) {
        words(
          client.id === configured
            ? '  Put this in CROMBOLO_API_CLIENT_SECRET, shown once:'
            : '  Its new secret, shown once:',
        )
        this.say(secret)
      }
      return { client: client.id, secret, oldSecretUntil: until, dryRun }
    })
  }
}
