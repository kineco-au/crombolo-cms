import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { shownValue } from '../../../support/describe.ts'
import { workspaceFlag } from '../../../support/in-workspace.ts'
import { profileFlags } from '../../../support/remote.ts'
import { pickVersion, withUndo } from '../../../support/undo.ts'

const shown = (value: unknown) => shownValue(value) || JSON.stringify(value ?? null)

/** Two versions of a page or Library item, or one and the current one, side by side (story 592). */
export default class ContentHistoryCompare extends BaseCommand {
  static override summary =
    "two of a page's versions compared, property by property, or one with the current one"
  static override description = [
    'With one version it is compared with the current one. --culture compares one language, with what every language shares; `shared` compares only that.',
    '`content rollback --culture` or `--property` restores what this shows.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content history compare /Home previous',
    '<%= config.bin %> content history compare /Home 1040 1042 --culture fr-FR',
  ]
  static override args = {
    page: Args.string({
      required: true,
      description:
        'the page: a path or a uuid, or a Library item as library:/…; a uuid on a hosted site',
    }),
    from: Args.string({
      required: true,
      description: 'the earlier version: its key, `previous` or `latest-published`',
    }),
    to: Args.string({ description: 'the later version; the current one when left out' }),
  }
  static override flags = {
    culture: Flags.string({
      summary: 'one language by its code, or `shared` for what every language shares',
    }),
    all: Flags.boolean({ summary: 'list what is the same too, not only what differs' }),
    workspace: workspaceFlag,
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      { name: 'page', type: 'object' },
      { name: 'from', type: 'string' },
      {
        name: 'to',
        type: 'string',
        description: 'the later version, or `draft` for the current one',
      },
      {
        name: 'rows',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'property', type: 'string', description: '`@name` for the name' },
            { name: 'name', type: 'string' },
            { name: 'culture', type: 'string', nullable: true },
            { name: 'from', type: 'string', nullable: true, description: 'the value as shown' },
            { name: 'to', type: 'string', nullable: true, description: 'the value as shown' },
            { name: 'same', type: 'boolean' },
            {
              name: 'removed',
              type: 'boolean',
              nullable: true,
              description: 'true for a property no longer on the page',
            },
          ],
        },
      },
    ],
    errors: ['not_found', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentHistoryCompare)
    const inWorkspace = flags.workspace ? { named: flags.workspace, reading: true } : undefined
    return withUndo(
      flags,
      'content-history',
      async (site) => {
        const history = await site.history(args.page)
        const from = pickVersion(history, args.from).id
        const to = args.to ? pickVersion(history, args.to).id : undefined
        const compared = await site.compare(history.page, from, to, flags.culture ?? 'all')
        this.say(
          `${history.page.name}: version ${from} against ${to ? `version ${to}` : 'the current one'}`,
        )
        const rows = flags.all ? compared.rows : compared.rows.filter((r) => !r.same)
        for (const row of rows) {
          const label =
            `${row.name}${row.culture ? ` (${row.culture})` : ''}${row.removed ? ', no longer on the page' : ''}`.padEnd(
              24,
            )
          this.say(
            row.same
              ? `  ${label} the same: ${shown(row.from)}`
              : `  ${label} ${shown(row.from)}  →  ${shown(row.to)}`,
          )
        }
        if (rows.length === 0) this.say('  Nothing differs.')
        return { ...compared, rows }
      },
      inWorkspace,
    )
  }
}
