import { generateUserPassword } from '@crombolo/core'
import { Args, Flags } from '@oclif/core'
import { CliError } from '../../errors.ts'
import { readStdin } from '../../support/prompt.ts'
import { profileFlags } from '../../support/remote.ts'
import { describeUser, UserCommand, userSummaryFields, withUsers } from '../../support/users.ts'

/** A new back-office user who can sign in at once (story 166). */
export default class UsersNew extends UserCommand {
  static override summary = 'make a user who can sign in at once'
  static override description = [
    '--password makes them a password and prints it once, alone on stdout; --stdin gives the one to use. With neither, they sign in only through an identity provider, on a site that has one.',
    'You can only add people to groups you own, and give a password only to someone whose access you have yourself. `users invite` gives a link they set their own password with.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> users new ada@example.com --name "Ada Lovelace" --group editor --password',
    'printf %s "$PASSWORD" | <%= config.bin %> users new ada@example.com --group editor --stdin',
  ]
  static override args = {
    email: Args.string({ required: true, description: 'their e-mail address' }),
  }
  static override flags = {
    group: Flags.string({
      required: true,
      summary: 'a user group they join, by alias',
      helpValue: '<alias>',
      multiple: true,
    }),
    name: Flags.string({ summary: 'their name; the address when not given', helpValue: '<name>' }),
    password: Flags.boolean({ summary: 'make them a password, printed once' }),
    stdin: Flags.boolean({ summary: 'read their password from stdin', exclusive: ['password'] }),
    handle: Flags.string({
      summary: 'what they are mentioned by, 2 to 30 letters; made from their name when not given',
      helpValue: '<handle>',
    }),
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
    ...profileFlags,
  }
  static override audit = { category: 'user', action: 'Create', entityType: 'User' } as const
  static override access = 'site' as const
  static override section = 'users' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      ...userSummaryFields,
      {
        name: 'password',
        type: 'string',
        nullable: true,
        description: 'with --password, the one made; null otherwise',
      },
      { name: 'dryRun', type: 'boolean' },
    ],
    errors: ['not_found', 'conflict', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(UsersNew)
    const password = flags.stdin
      ? await readStdin()
      : flags.password
        ? generateUserPassword()
        : undefined
    if (flags.stdin && !password)
      throw new CliError('usage', 'Nothing came on stdin to use as the password.')
    const dryRun = flags['dry-run']
    return withUsers(flags, async (site) => {
      if (flags.handle !== undefined) site.mayHandle()
      const { user } = await site.create(
        {
          email: args.email,
          name: flags.name,
          ...(flags.handle === undefined ? {} : { handle: flags.handle }),
          groups: flags.group,
          ...(password ? { signIn: { password } } : {}),
        },
        dryRun,
      )
      this.noted(site, user.key, !dryRun)
      const made = flags.password && password && !dryRun ? password : null
      const words = made ? this.progress : this.say
      words(
        `  ${dryRun ? 'would make' : 'made'} ${describeUser(user)}, in ${user.groups.join(', ')}`,
      )
      if (!password) words('  They have no password, so sign in only through an identity provider.')
      if (dryRun) words('\nNothing was changed (--dry-run).')
      if (made) {
        words('  Their password, shown once:')
        this.say(made)
      }
      return { ...user, password: made, dryRun }
    })
  }
}
