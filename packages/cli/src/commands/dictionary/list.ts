import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { contentSite } from '../../support/content-site.ts'
import { profileFlags } from '../../support/remote.ts'

export default class DictionaryList extends BaseCommand {
  static override summary = "the dictionary's items and the languages each is in"
  static override description =
    '--missing lists the items with no translation in a language, or an empty one.'
  static override examples = ['<%= config.bin %> dictionary list --missing fr-FR']
  static override flags = {
    missing: Flags.string({
      summary: 'only the items not translated into this language',
      helpValue: '<iso>',
    }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'translation' as const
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
            { name: 'name', type: 'string' },
            { name: 'parent', type: 'string', nullable: true },
            { name: 'languages', type: 'array', items: { type: 'string' } },
          ],
        },
      },
    ],
    errors: ['refused'],
  } as const

  async run() {
    const { flags } = await this.parse(DictionaryList)
    const { missing } = flags
    const site = await contentSite(this, flags)
    const { items } = await site.listDictionary({ missing })
    if (items.length === 0)
      this.say(missing ? `Everything is translated into ${missing}.` : 'No items.')
    for (const item of items)
      this.say(`  ${item.name.padEnd(30)} ${item.languages.join(', ') || '(no translations)'}`)
    return { items }
  }
}
