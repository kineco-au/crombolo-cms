import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { whereField } from '../../support/site-flags.ts'
import {
  cultureOf,
  groupFields,
  groupLine,
  type Synonyms,
  synonymFlags,
  withSynonyms,
} from '../../support/synonyms.ts'

/** A new group of words that mean the same in site search (story 596). */
export default class SynonymsAdd extends BaseCommand {
  static override summary = 'add words that mean the same in site search'
  static override description =
    'Give two or more; put a phrase in quotes. A word is in one group only: `synonyms update` adds to the one that has it. A search uses them within a minute.'
  static override strict = false
  static override examples = [
    '<%= config.bin %> synonyms add delivery shipping postage',
    '<%= config.bin %> synonyms add "gift card" voucher --culture en-GB',
  ]
  static override args = {
    words: Args.string({ required: true, description: 'the words and phrases' }),
  }
  static override flags = {
    accept: acceptFlag,
    culture: Flags.string({
      summary: 'the one language they are in; every language when not given',
      helpValue: '<iso>',
    }),
    ...synonymFlags,
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [whereField, ...groupFields],
    errors: ['usage', 'auth', 'conflict', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { argv, flags } = await this.parse(SynonymsAdd)
    const words = argv as string[]
    if (words.length < 2) this.fail('usage', 'Give two words or more that mean the same.')
    return withSynonyms(flags, async ({ where, ask }) => {
      const group = await ask<Synonyms>('POST', '', {
        words,
        culture: flags.culture === undefined ? null : cultureOf(flags.culture),
      })
      this.say(`  ${where}`)
      this.say(`  added    ${groupLine(group)}`)
      return { where, ...group }
    })
  }
}
