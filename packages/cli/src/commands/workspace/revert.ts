import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { onSite, siteFlags, whereField, workspaceArg } from '../../support/workspace-commands.ts'

const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default class WorkspaceRevert extends BaseCommand {
  static override summary =
    'put one page or file the workspace changed back as Main has it; one made there goes'
  static override examples = [
    '<%= config.bin %> workspace revert "Spring sale" /Home/Visit',
    '<%= config.bin %> workspace revert "Spring sale" stylesheets/site.css --json',
  ]
  static override args = {
    workspace: workspaceArg,
    item: Args.string({
      required: true,
      description:
        'a page by its key or its path (/Home/Visit), or a file by its path as `diff` shows it',
    }),
  }
  static override flags = { ...siteFlags }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'kind', type: 'string', description: 'page or file' },
      { name: 'item', type: 'string', description: 'the page’s key, or the file’s path' },
      { name: 'name', type: 'string' },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'conflict'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceRevert)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const page = args.item.startsWith('/') || KEY.test(args.item)
      const { undone } = await site.json<{
        undone: { page?: string; path?: string; name: string }
      }>(
        'DELETE',
        `workspaces/${chosen?.key}/changes`,
        page ? { page: args.item } : { path: args.item },
      )
      this.say(`  put back "${undone.name}" as Main has it`)
      return {
        kind: undone.page ? 'page' : 'file',
        item: undone.page ?? undone.path ?? args.item,
        name: undone.name,
      }
    })
  }
}
