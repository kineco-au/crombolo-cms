import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { profileFlags } from '../../support/remote.ts'
import { ago, goesSaid, lacksSaid, withUndo } from '../../support/undo.ts'

const KIND = { content: 'page', media: 'media', library: 'library' } as const

const binItemFields = [
  { name: 'key', type: 'string' },
  { name: 'name', type: 'string' },
  { name: 'kind', type: 'string', enum: ['content', 'media', 'library'] },
  { name: 'trashedAt', type: 'string', nullable: true },
  {
    name: 'goesAt',
    type: 'string',
    nullable: true,
    description:
      'when it is deleted by itself, unless something keeps it; null where nothing is, or on a site before 0.118.0',
  },
  {
    name: 'by',
    type: 'object',
    nullable: true,
    description: 'who put it in the bin; null when not a person, or not recorded',
    fields: [
      { name: 'key', type: 'string' },
      { name: 'name', type: 'string' },
    ],
  },
  {
    name: 'from',
    type: 'object',
    fields: [
      { name: 'key', type: 'string', nullable: true, description: 'null for the top level' },
      {
        name: 'path',
        type: 'string',
        nullable: true,
        description: '`/` for the top level, `library:/` in the Library',
      },
      {
        name: 'gone',
        type: 'boolean',
        description: 'the place has been deleted, or is in the bin too',
      },
    ],
  },
  {
    name: 'lacks',
    type: 'object',
    optional: true,
    description: 'what it would come back without; absent where nothing',
    fields: [
      {
        name: 'types',
        type: 'array',
        items: { type: 'string' },
        description: 'removed types it is made of: it is not restored until they are back',
      },
      {
        name: 'uses',
        type: 'array',
        items: { type: 'string' },
        description: 'what it uses that is in the bin too, by name',
      },
    ],
  },
] as const

/** What is in the recycle bin (story 353). */
export default class RecycleBinList extends BaseCommand {
  static override summary =
    'list what is in the recycle bin: name, when, by whom, where it came from and when it goes'
  static override description =
    'Pages, media and the Library, unless --content, --media or --library names one: what was put in the bin, not what went with it. `recycle-bin restore` puts one back. Each goes by itself after CROMBOLO_RECYCLE_BIN_DAYS, 30 unless the site says otherwise.'
  static override examples = [
    '<%= config.bin %> recycle-bin list',
    '<%= config.bin %> recycle-bin list --media --older-than 30 --profile production',
  ]
  static override flags = {
    content: Flags.boolean({ summary: 'only pages', exclusive: ['media', 'library'] }),
    media: Flags.boolean({ summary: 'only media', exclusive: ['content', 'library'] }),
    library: Flags.boolean({
      summary: 'only Library items and folders',
      exclusive: ['content', 'media'],
    }),
    'older-than': Flags.integer({
      summary: 'only what was trashed more than this many days ago',
      min: 0,
    }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = ['site', 'media', 'library'] as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      { name: 'items', type: 'array', items: { type: 'object', fields: binItemFields } },
      {
        name: 'hidden',
        type: 'integer',
        optional: true,
        description: 'how many more you may not open; absent where none',
      },
    ],
    errors: ['refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(RecycleBinList)
    const kinds = (['content', 'media', 'library'] as const).filter(
      (kind) => (!flags.content && !flags.media && !flags.library) || flags[kind],
    )
    return withUndo(flags, 'recycle-bin', async (site) => {
      const { items, hidden } = await site.bin(kinds, flags['older-than'])
      const now = Date.now()
      for (const item of items) {
        const from = item.from.gone ? 'from a place that is gone' : `from ${item.from.path ?? '/'}`
        const by = item.by ? ` by ${item.by.name}` : ''
        const goes = goesSaid(item, now)
        this.say(
          `  ${KIND[item.kind].padEnd(7)} ${item.name.padEnd(24)} ${from.padEnd(28)} trashed${by}, ${ago(item.trashedAt, now)}${goes ? `, ${goes}` : ''}`,
        )
        for (const says of lacksSaid(item)) this.say(`          ${says}`)
      }
      if (hidden > 0) this.say(`  ${hidden} ${hidden === 1 ? 'item' : 'items'} you may not open`)
      else if (items.length === 0) this.say('  The recycle bin is empty.')
      return { items, ...(hidden > 0 ? { hidden } : {}) }
    })
  }
}
