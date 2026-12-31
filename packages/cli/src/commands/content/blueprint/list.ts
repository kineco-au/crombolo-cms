import { Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { contentSite } from '../../../support/content-site.ts'
import { workspaceFlag } from '../../../support/in-workspace.ts'
import { profileFlags } from '../../../support/remote.ts'

/** The site's blueprints (story 358), as the Settings tree lists them. */
export default class ContentBlueprintList extends BaseCommand {
  static override summary = 'list the blueprints new pages can start from: name, type and folder'
  static override description =
    "A blueprint is a page's values saved as a starting point for new pages of its type. --type lists one type's."
  static override examples = [
    '<%= config.bin %> content blueprint list',
    '<%= config.bin %> content blueprint list --type contentPage',
  ]
  static override flags = {
    type: Flags.string({ summary: "only this page type's", helpValue: '<type>' }),
    workspace: workspaceFlag,
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = ['site', 'settings'] as const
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
            { name: 'key', type: 'string' },
            { name: 'name', type: 'string' },
            { name: 'type', type: 'string', description: "its type's alias" },
            { name: 'folder', type: 'string', description: 'empty at the top' },
          ],
        },
      },
    ],
    errors: ['not_found'],
  } as const

  async run() {
    const { flags } = await this.parse(ContentBlueprintList)
    const site = await contentSite(this, flags)
    const { items } = await site.listBlueprints({ type: flags.type })
    if (items.length === 0)
      this.say(flags.type ? `"${flags.type}" has no blueprints.` : 'The site has no blueprints.')
    for (const item of items)
      this.say(`  ${item.name}  (${item.type})${item.folder ? `  in ${item.folder}` : ''}`)
    return { items }
  }
}
