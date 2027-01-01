import { storedUuid } from '@crombolo/core'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { profileFlags } from '../../support/remote.ts'
import { TOP } from '../../support/tree.ts'
import { lacksSaid, pickBinItem, refuseGonePlace, withUndo } from '../../support/undo.ts'

/** A page, media item, Library item or folder back out of the recycle bin, with what was below it (story 353). */
export default class RecycleBinRestore extends BaseCommand {
  static override summary =
    'put a page, media item, or Library item or folder back where it came from, with what was below it'
  static override description = [
    'The item is named by its key, by the path it was at (`/Home/Visit us`, `library:/Offers/Winter`), or by its name when only one item in the bin has it. `recycle-bin list` shows each.',
    `When the place it came from is gone, it is refused unless --to gives another: a page or folder, or ${TOP} for the top level. A media branch large enough to be restored in the background is followed until it is done.`,
    'It comes back as a draft, by a change of its own, which `revert` takes back.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> recycle-bin restore "/Home/Visit us"',
    '<%= config.bin %> recycle-bin restore cover.png --to /Images',
    '<%= config.bin %> recycle-bin restore library:/Offers',
  ]
  static override args = {
    item: Args.string({
      required: true,
      description: 'the item: a key, the path it was at, or its name',
    }),
  }
  static override flags = {
    accept: acceptFlag,
    to: Flags.string({
      summary: `restore it here instead: a path or uuid, or ${TOP} for the top level; a uuid on a hosted site`,
      helpValue: '<parent>',
    }),
    content: Flags.boolean({ summary: 'only look among pages', exclusive: ['media', 'library'] }),
    media: Flags.boolean({ summary: 'only look among media', exclusive: ['content', 'library'] }),
    library: Flags.boolean({
      summary: 'only look in the Library',
      exclusive: ['content', 'media'],
    }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = ['site', 'media', 'library'] as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      {
        name: 'item',
        type: 'object',
        fields: [
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string' },
          { name: 'kind', type: 'string', enum: ['content', 'media', 'library'] },
        ],
      },
      {
        name: 'to',
        type: 'object',
        nullable: true,
        description: 'where it went; null for the top level',
        fields: [
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string' },
        ],
      },
      {
        name: 'change',
        type: 'object',
        nullable: true,
        description:
          'the change it made, which `revert` takes back; null for a large media branch, or from a site older than 0.118.0',
        fields: [
          { name: 'id', type: 'string' },
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string' },
        ],
      },
    ],
    errors: ['not_found', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(RecycleBinRestore)
    const kinds = (['content', 'media', 'library'] as const).filter(
      (kind) => (!flags.content && !flags.media && !flags.library) || flags[kind],
    )
    return withUndo(flags, 'recycle-bin', async (site) => {
      site.mayChange()
      const { items } = await site.bin(kinds)
      const key = storedUuid(args.item.trim())
      if (key && !items.some((one) => one.key === key)) await site.refuseWentWith(key, kinds)
      const item = pickBinItem(items, args.item)
      const named = flags.to === undefined ? undefined : await site.place(item.kind, flags.to)
      if (named === undefined) refuseGonePlace(item)
      for (const says of lacksSaid(item)) this.say(`  ${item.name}: ${says}`)
      const { name = item.name, warnings = [], change } = await site.restore(this, item, named)
      const to =
        named !== undefined
          ? named
          : item.from.key
            ? { key: item.from.key, name: item.from.path ?? item.from.key }
            : null
      this.say(`  restored ${item.name} to ${to ? to.name : 'the top level'}`)
      if (change) this.say(`  change ${change.name}`)
      for (const warning of warnings) this.say(`  ${warning}`)
      return { item: { key: item.key, name, kind: item.kind }, to, change: change ?? null }
    })
  }
}
