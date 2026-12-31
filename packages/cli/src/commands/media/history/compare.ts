import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { shownValue } from '../../../support/describe.ts'
import { workspaceFlag } from '../../../support/in-workspace.ts'
import { cultureFlag, pickMediaVersion, withMediaLibrary } from '../../../support/media-library.ts'
import { profileFlags } from '../../../support/remote.ts'

const shown = (value: unknown) => {
  const file = value as { name?: string; kept?: boolean } | null
  return typeof file?.kept === 'boolean'
    ? `${file.name}${file.kept ? '' : ', no longer kept'}`
    : shownValue(value) || JSON.stringify(value ?? null)
}

/** Two versions of a media item, or one and the current, side by side (story 846). */
export default class MediaHistoryCompare extends BaseCommand {
  static override summary = "two of a media item's versions compared, or one with the current"
  static override examples = [
    '<%= config.bin %> media history compare /Gallery/hero.jpg previous',
    '<%= config.bin %> media history compare /Gallery/hero.jpg 1040 1042 --culture de-DE',
  ]
  static override args = {
    item: Args.string({ required: true, description: 'the media item: a path or a uuid' }),
    from: Args.string({
      required: true,
      description: 'the earlier version: its key, or `previous`',
    }),
    to: Args.string({ description: 'the later version; the current one when left out' }),
  }
  static override flags = {
    culture: cultureFlag('compare one language'),
    all: Flags.boolean({ summary: 'list what is the same too, not only what differs' }),
    workspace: workspaceFlag,
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'media' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      { name: 'page', type: 'object', description: 'the item' },
      { name: 'from', type: 'string' },
      { name: 'to', type: 'string', description: 'the later version, or `draft` for the current' },
      {
        name: 'rows',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'property', type: 'string' },
            { name: 'name', type: 'string' },
            { name: 'culture', type: 'string', nullable: true },
            {
              name: 'from',
              type: 'string',
              nullable: true,
              description: 'the value as shown; a file as { src, name, kept }',
            },
            { name: 'to', type: 'string', nullable: true, description: 'as `from`' },
            { name: 'same', type: 'boolean' },
          ],
        },
      },
    ],
    errors: ['not_found', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(MediaHistoryCompare)
    return withMediaLibrary(
      flags,
      'media-history',
      async (site) => {
        const history = await site.history(args.item)
        const from = pickMediaVersion(history, args.from).id
        const to = args.to ? pickMediaVersion(history, args.to).id : undefined
        const compared = await site.compare(history.page.key, from, to, flags.culture)
        this.say(
          `${history.page.name}: version ${from} against ${to ? `version ${to}` : 'the current one'}`,
        )
        const rows = flags.all ? compared.rows : compared.rows.filter((r) => !r.same)
        for (const row of rows) {
          const label = `${row.name}${row.culture ? ` (${row.culture})` : ''}`.padEnd(24)
          this.say(
            row.same
              ? `  ${label} the same: ${shown(row.from)}`
              : `  ${label} ${shown(row.from)}  →  ${shown(row.to)}`,
          )
        }
        if (rows.length === 0) this.say('  Nothing differs.')
        return { ...compared, rows }
      },
      { reading: true },
    )
  }
}
