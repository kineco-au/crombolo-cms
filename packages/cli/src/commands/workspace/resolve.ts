import { readFileSync } from 'node:fs'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { orChange, WORKSPACE_OR_CHANGE } from '../../support/change-commands.ts'
import { onSite, siteFlags, whereField } from '../../support/workspace-commands.ts'

const LINKED = 'linked:'
const MARKERS = /^(<{7}|={7}|>{7})( |$)/m

export default class WorkspaceResolve extends BaseCommand {
  static override summary =
    'settle one conflict: a page’s part by --mine or --theirs, a file by those or its merged text'
  static override examples = [
    '<%= config.bin %> workspace resolve "Spring sale" 2f6c…#title|| --mine',
    '<%= config.bin %> workspace resolve "Spring sale" components/banner.tsx --file banner.tsx',
    '<%= config.bin %> workspace resolve "Spring sale" linked:components/banner.tsx --theirs',
  ]
  static override args = {
    workspace: Args.string({ required: true, description: WORKSPACE_OR_CHANGE }),
    item: Args.string({
      required: true,
      description:
        'a page’s part as `conflicts` names it (<key>#<part>), or a file’s path; either after linked: for one with the site it is linked to. With the @ and letters `conflicts` ends it with, it is refused where either side changed since',
    }),
  }
  static override flags = {
    ...siteFlags,
    mine: Flags.boolean({
      summary: 'keep the workspace’s, or the change’s',
      exclusive: ['theirs', 'file', 'value'],
    }),
    theirs: Flags.boolean({
      summary: 'take Main’s, or the linked site’s',
      exclusive: ['mine', 'file', 'value'],
    }),
    file: Flags.string({ summary: 'a file’s merged text, from this file', helpValue: '<path>' }),
    value: Flags.string({ summary: 'a file’s merged text, given here', helpValue: '<text>' }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'item', type: 'string' },
      { name: 'resolved', type: 'boolean' },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceResolve)
    if (!flags.mine && !flags.theirs && flags.file === undefined && flags.value === undefined)
      this.fail('usage', 'Say how: --mine, --theirs, --file <path> or --value <text>.')
    return onSite(
      this,
      flags,
      args.workspace,
      async (site, chosen) => {
        // Story 730: one with the workspace it is linked to on another site.
        const linked = args.item.startsWith(LINKED)
        const named = linked ? args.item.slice(LINKED.length) : args.item
        const [, item, against] = /^(.*?)(?:@([0-9a-f]{12}))?$/s.exec(named) as unknown as [
          string,
          string,
          string | undefined,
        ]
        const page = /^([0-9a-f-]{36})#(.+)$/i.exec(item)
        if (page) {
          if (!flags.mine && !flags.theirs)
            this.fail('usage', 'A page’s part is settled with --mine or --theirs.')
          await site.json('POST', `workspaces/${chosen?.key}/conflicts`, {
            page: page[1],
            answers: { [page[2] as string]: flags.mine ? 'mine' : 'theirs' },
            ...(against ? { against: { [page[2] as string]: against } } : {}),
            ...(linked ? { linked } : {}),
          })
        } else {
          const text = flags.file !== undefined ? readFileSync(flags.file, 'utf8') : flags.value
          if (text !== undefined && MARKERS.test(text))
            this.fail('refused', `${args.item} still holds conflict markers: settle them first.`)
          await site.json('POST', `workspaces/${chosen?.key}/files/resolve`, {
            path: item,
            ...(against ? { against } : {}),
            ...(linked ? { linked } : {}),
            ...(text !== undefined ? { text } : { side: flags.mine ? 'mine' : 'theirs' }),
          })
        }
        this.say(`  resolved ${args.item}`)
        return { item: args.item, resolved: true }
      },
      orChange,
    )
  }
}
