import { BaseCommand } from '../../base.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'
import { groupFields, groupLine, type Synonyms, withSynonyms } from '../../support/synonyms.ts'

interface Checked {
  provider: string
  same: boolean
  missing: Synonyms[]
  extra: number
}

/** Whether the search service holds the site's synonyms (story 596). */
export default class SynonymsCheck extends BaseCommand {
  static override summary = 'whether the search service holds the site’s synonyms'
  static override description =
    'What was changed in the last minute may not be there yet. A running site sends what differs by itself, all of them at least once an hour.'
  static override examples = ['<%= config.bin %> synonyms check --profile production']
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'provider', type: 'string' },
      { name: 'same', type: 'boolean' },
      {
        name: 'missing',
        type: 'array',
        items: { type: 'object', fields: groupFields },
        description: 'groups it does not hold, or holds otherwise',
      },
      { name: 'extra', type: 'integer', description: 'groups it holds that the site does not' },
    ],
    errors: ['auth', 'refused', 'unavailable'],
    outcomes: ['problems_found'],
  } as const

  async run() {
    const { flags } = await this.parse(SynonymsCheck)
    return withSynonyms(flags, async ({ where, ask }) => {
      const found = await ask<Checked>('GET', '/check')
      this.say(`  ${where}`)
      if (found.same) this.say(`  ${found.provider} holds the same synonyms.`)
      for (const group of found.missing) this.say(`  missing  ${groupLine(group)}`)
      if (found.extra > 0) this.say(`  extra    ${found.extra} that the site does not have`)
      if (!found.same) this.outcome = 'problems_found'
      return { where, ...found }
    })
  }
}
