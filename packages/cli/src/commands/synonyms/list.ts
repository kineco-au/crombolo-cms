import { BaseCommand } from '../../base.ts'
import { workspaceFlag } from '../../support/in-workspace.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'
import { groupFields, groupLine, withSynonyms } from '../../support/synonyms.ts'

/** The words that mean the same in site search (story 596). */
export default class SynonymsList extends BaseCommand {
  static override summary = 'the words that mean the same in site search'
  static override examples = [
    '<%= config.bin %> synonyms list',
    '<%= config.bin %> synonyms list --profile production -o json',
  ]
  static override flags = { workspace: workspaceFlag, ...profileFlags }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      { name: 'items', type: 'array', items: { type: 'object', fields: groupFields } },
    ],
    errors: ['auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(SynonymsList)
    return withSynonyms(
      flags,
      async ({ where, groups }) => {
        const items = await groups()
        this.say(`  ${where}`)
        for (const group of items) this.say(`  ${groupLine(group)}`)
        if (items.length === 0) this.say('  No synonyms yet.')
        return { where, items }
      },
      { reading: true },
    )
  }
}
