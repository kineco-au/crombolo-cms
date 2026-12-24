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

/** Words added to a group or taken out of it, or its language changed (story 596). */
export default class SynonymsUpdate extends BaseCommand {
  static override summary = 'change words that mean the same in site search'
  static override examples = [
    '<%= config.bin %> synonyms update delivery --add courier',
    '<%= config.bin %> synonyms update delivery --take-out postage --culture all',
  ]
  static override args = {
    word: Args.string({ required: true, description: 'any word in the group, or its id' }),
  }
  static override flags = {
    accept: acceptFlag,
    add: Flags.string({ summary: 'a word or phrase to add', multiple: true, helpValue: '<word>' }),
    'take-out': Flags.string({
      summary: 'a word or phrase to take out',
      multiple: true,
      helpValue: '<word>',
    }),
    culture: Flags.string({
      summary: 'the one language they are in, or all',
      helpValue: '<iso>',
    }),
    ...synonymFlags,
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [whereField, ...groupFields],
    errors: ['usage', 'auth', 'conflict', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(SynonymsUpdate)
    const { add = [], 'take-out': out = [], culture } = flags
    if (add.length === 0 && out.length === 0 && culture === undefined)
      this.fail('usage', 'Say what to change: --add, --take-out or --culture.')
    const { synonymWord } = await import('@crombolo/data')
    return withSynonyms(flags, async ({ where, ask, group }) => {
      const was = await group(args.word)
      const missing = out.find(
        (word) => !was.words.some((held) => synonymWord(held) === synonymWord(word)),
      )
      if (missing !== undefined)
        this.fail('not_found', `“${missing}” is not one of ${was.words.join(', ')}.`)
      const gone = new Set(out.map(synonymWord))
      const saved = await ask<Synonyms>('PUT', `/${was.id}`, {
        words: [...was.words.filter((word) => !gone.has(synonymWord(word))), ...add],
        ...(culture === undefined ? {} : { culture: cultureOf(culture) }),
      })
      this.say(`  ${where}`)
      this.say(`  saved    ${groupLine(saved)}`)
      return { where, ...saved }
    })
  }
}
