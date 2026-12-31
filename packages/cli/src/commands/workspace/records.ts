import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { problemOf } from '../../remote/client.ts'
import {
  onSite,
  siteFlags,
  whereField,
  workspaceOrEnvironmentArg,
} from '../../support/workspace-commands.ts'

interface Listed {
  /** `entry`, `member`, `order`, `page`, or a kind of the site's own code (story 733). */
  kind: string
  key: string
  name: string
  detail: string | null
  state: 'made' | 'changed' | 'deleted'
  madeAt: string
}

const STATE_WORDS = { made: 'new', changed: 'changed', deleted: 'deleted' } as const

export default class WorkspaceRecords extends BaseCommand {
  static override summary =
    'the temporary records your own visits to a workspace’s site made; --clear destroys them'
  static override examples = [
    '<%= config.bin %> workspace records "Spring sale"',
    '<%= config.bin %> workspace records "Spring sale" --kind member -o json',
    '<%= config.bin %> workspace records "Spring sale" --clear',
  ]
  static override args = { workspace: workspaceOrEnvironmentArg }
  static override flags = {
    ...siteFlags,
    kind: Flags.string({
      summary:
        "only records of this kind: entry, member, page, order on a site with a shop, or one of the site's own code",
      exclusive: ['clear'],
    }),
    clear: Flags.boolean({ summary: 'destroy them, every kind' }),
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      {
        name: 'items',
        type: 'array',
        items: { type: 'object' },
        description: 'each record: kind, key, name, detail, state, madeAt; none after --clear',
      },
      {
        name: 'kinds',
        type: 'array',
        items: { type: 'object' },
        description: 'how many of each kind there are: kind, count',
      },
      { name: 'cleared', type: 'number', description: 'with --clear, how many went' },
    ],
    errors: ['usage', 'auth', 'not_found'],
  } as const

  async run() {
    const { args, flags } = await this.parse(WorkspaceRecords)
    return onSite(this, flags, args.workspace, async (site, chosen) => {
      const at = `workspaces/${chosen?.key}/records`
      if (flags.clear) {
        const { cleared } = await site.json<{ cleared: number }>('DELETE', at)
        this.say(`  cleared ${cleared} temporary record${cleared === 1 ? '' : 's'}`)
        return { items: [], kinds: [], cleared }
      }
      const all = await site.json<{
        items: Listed[]
        kinds: Array<{ kind: string; count: number }>
      }>('GET', at)
      const { kinds } = all
      // One it lists none of may still be a kind, as an order is where there is a shop.
      if (flags.kind !== undefined && !kinds.some((k) => k.kind === flags.kind)) {
        const asked = await site.call('GET', `${at}?kind=${encodeURIComponent(flags.kind)}`)
        if (asked.status === 400) throw new CliError('usage', (await problemOf(asked)).message)
      }
      const items = flags.kind ? all.items.filter((r) => r.kind === flags.kind) : all.items
      if (items.length === 0) this.say('  no temporary records')
      for (const r of items)
        this.say(
          `  ${r.kind.padEnd(7)} ${r.name}${r.detail ? `  ${r.detail}` : ''}  ${STATE_WORDS[r.state]}`,
        )
      return { items, kinds }
    })
  }
}
