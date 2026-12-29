import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { onSite, siteFlags, whereField, workspaceArg } from '../../support/workspace-commands.ts'

const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface Clash {
  id: string
  field: string
  against?: string
}

export default class WorkspaceUpdate extends BaseCommand {
  static override summary =
    "bring Main's changes into one page or file the workspace changed; where both changed the same field or lines, --keep says whose"
  static override examples = [
    '<%= config.bin %> workspace update "Spring sale" /Home/Visit',
    '<%= config.bin %> workspace update "Spring sale" stylesheets/site.css --keep mine --json',
  ]
  static override args = {
    workspace: workspaceArg,
    item: Args.string({
      required: true,
      description:
        'a page by its key or its path (/Home/Visit), or a file by its path as `diff` shows it',
    }),
  }
  static override flags = {
    ...siteFlags,
    keep: Flags.string({
      options: ['mine', 'main'],
      summary:
        'where both changed the same field or lines, keep the workspace’s or Main’s, for all',
    }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'kind', type: 'string', description: 'page or file' },
      { name: 'item', type: 'string', description: 'the page’s key, or the file’s path' },
      { name: 'name', type: 'string' },
      {
        name: 'kept',
        type: 'string',
        description: 'mine or main, where both changed it; absent where nothing clashed',
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'conflict'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceUpdate)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const page = args.item.startsWith('/') || KEY.test(args.item)
      const named = page ? { page: args.item } : { path: args.item }
      const key = chosen?.key as string
      const query = page
        ? `page=${encodeURIComponent(args.item)}`
        : `path=${encodeURIComponent(args.item)}`
      const said = await site.json<{ item: { name: string }; clashes: Clash[] }>(
        'GET',
        `workspaces/${key}/changes/diff?${query}`,
      )
      if (said.clashes.length > 0 && !flags.keep) {
        for (const clash of said.clashes) this.say(`  both changed  ${clash.field}`)
        throw new CliError(
          'conflict',
          `Main and this workspace both changed ${said.item.name}: ${said.clashes.map((c) => c.field).join(', ')}.`,
          {
            hint: '--keep mine or --keep main says whose to keep',
            details: { clashes: said.clashes.map((c) => c.field) },
          },
        )
      }
      const { updated } = await site.json<{
        updated: { page?: string; path?: string; name: string }
      }>('POST', `workspaces/${key}/changes/update`, {
        ...named,
        ...(flags.keep ? { keep: flags.keep } : {}),
        against: Object.fromEntries(said.clashes.map((c) => [c.id, c.against])),
      })
      this.say(`  brought Main's changes into "${updated.name}"`)
      return {
        kind: updated.page ? 'page' : 'file',
        item: updated.page ?? updated.path ?? args.item,
        name: updated.name,
        ...(said.clashes.length > 0 && flags.keep ? { kept: flags.keep } : {}),
      }
    })
  }
}
