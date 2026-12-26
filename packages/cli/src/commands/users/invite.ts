import { Args, Flags } from '@oclif/core'
import { many } from '../../support/flags.ts'
import { profileFlags } from '../../support/remote.ts'
import { handleField, UserCommand, withUsers } from '../../support/users.ts'

export default class UsersInvite extends UserCommand {
  static override summary = 'create a user and print the link they set their password with'
  static override description =
    'The link is printed rather than e-mailed, so it works on a site with no e-mail delivery. It is used once, and expires as an invitation does. Whoever has it can sign in as them, so you can only invite someone whose access you have yourself.'
  static override examples = [
    '<%= config.bin %> users invite editor@example.com --group editor --name "Ada Lovelace"',
    '<%= config.bin %> users invite editor@example.com --group editor --profile production',
  ]
  static override args = {
    email: Args.string({ required: true, description: 'their e-mail address' }),
  }
  static override flags = {
    group: many('a user group, by alias; repeatable', '<alias>'),
    name: Flags.string({ summary: 'their name; the address when not given', helpValue: '<name>' }),
    handle: Flags.string({
      summary: 'what they are mentioned by, 2 to 30 letters; made from their name when not given',
      helpValue: '<handle>',
    }),
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
    ...profileFlags,
  }
  static override audit = { category: 'user', action: 'Invite', entityType: 'User' } as const
  static override access = 'site' as const
  static override section = 'users' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'id', type: 'string', description: 'empty with --dry-run' },
      { name: 'email', type: 'string' },
      handleField,
      { name: 'groups', type: 'array', items: { type: 'string' } },
      { name: 'link', type: 'string', description: 'empty with --dry-run' },
      { name: 'dryRun', type: 'boolean' },
    ],
    errors: ['usage', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(UsersInvite)
    if (flags.group.length === 0)
      this.fail('usage', 'An invited user needs at least one group.', 'Pass --group <alias>.')
    const dryRun = flags['dry-run']
    return withUsers(flags, async (site) => {
      if (flags.handle !== undefined) site.mayHandle()
      const made = await site.create(
        {
          email: args.email,
          name: flags.name,
          ...(flags.handle === undefined ? {} : { handle: flags.handle }),
          groups: flags.group,
          signIn: 'link',
        },
        dryRun,
      )
      this.noted(site, made.user.key, !dryRun)
      const link = made.link ?? ''
      this.say(
        `  ${dryRun ? 'would invite' : 'invited'}  ${args.email} to ${flags.group.join(', ')}`,
      )
      if (dryRun) this.say('\nNothing was changed (--dry-run).')
      else this.say(link)
      if (link.startsWith('/'))
        this.warning(
          '  note     the link is a path on the site: set CROMBOLO_APPLICATION_URL to print the whole address',
        )
      return {
        id: made.user.key,
        email: args.email,
        handle: made.user.handle,
        groups: flags.group,
        link,
        dryRun,
      }
    })
  }
}
