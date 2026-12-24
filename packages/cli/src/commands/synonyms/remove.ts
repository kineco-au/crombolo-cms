import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { confirm } from '../../support/prompt.ts'
import { whereField } from '../../support/site-flags.ts'
import {
  groupFields,
  groupLine,
  type Synonyms,
  synonymFlags,
  withSynonyms,
} from '../../support/synonyms.ts'

/** A group of synonyms removed (story 596). */
export default class SynonymsRemove extends BaseCommand {
  static override summary = 'remove words that mean the same in site search'
  static override description =
    'The whole group goes; `synonyms update --take-out` takes out one word. Asks first, unless --yes.'
  static override examples = ['<%= config.bin %> synonyms remove delivery --yes']
  static override args = {
    word: Args.string({ required: true, description: 'any word in the group, or its id' }),
  }
  static override flags = {
    accept: acceptFlag,
    yes: Flags.boolean({ summary: "don't ask" }),
    ...synonymFlags,
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [whereField, ...groupFields],
    errors: ['auth', 'confirmation_required', 'conflict', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(SynonymsRemove)
    return withSynonyms(flags, async ({ where, ask, group }) => {
      const found = await group(args.word)
      this.say(`  ${where}`)
      if (!flags.yes) await confirm(`  Remove ${groupLine(found)}? [y/N]`, { bypass: '--yes' })
      const removed = await ask<Synonyms>('DELETE', `/${found.id}`)
      this.say(`  removed  ${groupLine(removed)}`)
      return { where, ...removed }
    })
  }
}
