import { groupsListed } from '@crombolo/server'
import { BaseCommand } from '../../../base.ts'
import { profileFlags } from '../../../support/remote.ts'
import { groupsHere, siteDefinitions } from '../../../support/site-definitions.ts'
import { onHostedGroups } from '../../../support/users.ts'

/** The user groups: the site's own, and those made in the back office (story 251). */
export default class UsersGroupsList extends BaseCommand {
  static override summary = "the user groups: the site's own, and those made in the back office"
  static override description =
    "The site's own groups travel with it and the `users groups` commands change them. One made in the back office lives in this environment's database alone: `crombolo users groups export <alias>` makes it one of the site's."
  static override examples = [
    '<%= config.bin %> users groups list',
    '<%= config.bin %> users groups list --profile live',
  ]
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override section = 'users' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      {
        name: 'items',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'alias', type: 'string' },
            { name: 'name', type: 'string' },
            { name: 'source', type: 'string' },
            { name: 'users', type: 'integer', nullable: true },
          ],
        },
      },
    ],
  } as const

  async run() {
    const { flags } = await this.parse(UsersGroupsList)
    const items =
      (await onHostedGroups(flags, (groups) => groups.list())) ?? (await this.itemsHere())
    for (const item of items)
      this.say(
        `  ${item.alias.padEnd(24)} ${item.name.padEnd(28)} ${item.source === 'site' ? "the site's own" : 'made in the back office'}${item.users === null ? '' : `  ${item.users} user(s)`}`,
      )
    if (items.length === 0) this.say('No user groups.')
    return { items }
  }

  private async itemsHere() {
    const { config, loaded } = await siteDefinitions()
    return groupsListed(await groupsHere(config, loaded))
  }
}
