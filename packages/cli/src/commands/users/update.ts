import { PictureRefused, squarePicture } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { CliError } from '../../errors.ts'
import { profileFlags } from '../../support/remote.ts'
import { describeUser, UserCommand, userSummaryFields, withUsers } from '../../support/users.ts'

const FIELD_WORDS = {
  name: 'name',
  email: 'e-mail',
  userName: 'username',
  handle: 'handle',
  groups: 'groups',
  uiLanguage: 'language',
  picture: 'picture',
} as const

/** The middle of a picture as it is kept: a square, without what the file says of the photo. */
async function squareOf(path: string): Promise<Uint8Array> {
  const file = Bun.file(path)
  if (!(await file.exists())) throw new CliError('not_found', `There is no file ${path}.`)
  try {
    return await squarePicture(await file.bytes())
  } catch (error) {
    if (error instanceof PictureRefused) throw new CliError('usage', error.message)
    throw error
  }
}

/** A user's name, e-mail, handle, groups, language or picture changed; what is not named is kept (story 356). */
export default class UsersUpdate extends UserCommand {
  static override summary = "change a user's name, e-mail, handle, groups, language or picture"
  static override description =
    "What is not named is kept. Only an administrator changes an administrator's account, and anyone else adds people to, or takes them out of, only the groups they own. Where a user works is their groups': `users groups update` sets where a group starts. A picture is kept as the square in its middle, and one removed shows their initials."
  static override examples = [
    '<%= config.bin %> users update ada@example.com --name "Ada King"',
    '<%= config.bin %> users update ada@example.com --group editor --remove-group writer',
    '<%= config.bin %> users update ada@example.com --remove-group writer --new-owner jonas@example.com',
    '<%= config.bin %> users update ada@example.com --picture ada.jpg',
    '<%= config.bin %> users update ada@example.com --handle adaking',
  ]
  static override args = {
    user: Args.string({
      required: true,
      description: 'their e-mail address, username, @handle or key',
    }),
  }
  static override flags = {
    name: Flags.string({ summary: 'their new name', helpValue: '<name>' }),
    email: Flags.string({ summary: 'their new e-mail address', helpValue: '<email>' }),
    handle: Flags.string({
      summary: 'what they are mentioned by, 2 to 30 letters',
      helpValue: '<handle>',
    }),
    group: Flags.string({ summary: 'a group they join', helpValue: '<alias>', multiple: true }),
    'remove-group': Flags.string({
      summary: 'a group they leave',
      helpValue: '<alias>',
      multiple: true,
    }),
    'ui-language': Flags.string({
      summary: 'the language the back office shows them, such as en-US',
      helpValue: '<iso>',
    }),
    picture: Flags.string({
      summary: 'a picture of them',
      helpValue: '<file>',
      exclusive: ['no-picture'],
    }),
    'no-picture': Flags.boolean({ summary: 'take their picture away' }),
    'new-owner': Flags.string({
      summary: 'who takes the open workspaces of anyone the change takes rights from',
      helpValue: '<user>',
    }),
    ...profileFlags,
  }
  static override audit = { category: 'user', action: 'Save', entityType: 'User' } as const
  static override access = 'site' as const
  static override section = 'users' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      ...userSummaryFields,
      {
        name: 'changed',
        type: 'array',
        items: {
          type: 'string',
          enum: ['name', 'email', 'userName', 'handle', 'groups', 'uiLanguage', 'picture'],
        },
        description: 'what changed; empty when it was so already',
      },
    ],
    errors: ['not_found', 'conflict', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(UsersUpdate)
    const square = flags.picture === undefined ? null : await squareOf(flags.picture)
    const pictured = square !== null || flags['no-picture']
    return withUsers(flags, async (site) => {
      if (pictured) site.mayPicture()
      if (flags.handle !== undefined) site.mayHandle()
      const user = await site.find(args.user)
      const done = await site.change(
        user.key,
        {
          ...(flags.name !== undefined ? { name: flags.name } : {}),
          ...(flags.email !== undefined ? { email: flags.email } : {}),
          ...(flags.handle !== undefined ? { handle: flags.handle } : {}),
          ...(flags['ui-language'] !== undefined ? { uiLanguage: flags['ui-language'] } : {}),
          addGroups: flags.group ?? [],
          removeGroups: flags['remove-group'] ?? [],
        },
        flags['new-owner'],
      )
      const changed: Array<keyof typeof FIELD_WORDS> = [...done.changed]
      if (pictured && (await site.picture(user.key, square))) changed.push('picture')
      this.noted(site, done.user.key, changed.length > 0)
      this.say(
        changed.length > 0
          ? `  saved    ${describeUser(done.user)}: ${changed.map((f) => FIELD_WORDS[f]).join(', ')}`
          : `  ${describeUser(done.user)}: no change`,
      )
      return { ...done.user, changed }
    })
  }
}
