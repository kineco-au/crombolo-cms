import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  onTranslation,
  type PageStatus,
  statusFields,
  statusLines,
  translationFlags,
} from '../../support/translation.ts'

export default class TranslationMark extends BaseCommand {
  static override summary = 'say that a language of a page is up to date with its source'
  static override description =
    'For a translation made by hand, so only later changes to the source show.'
  static override examples = ['<%= config.bin %> translation mark /about --language fr-FR']
  static override args = {
    page: Args.string({ required: true, description: 'the page: a path or a uuid' }),
  }
  static override flags = {
    ...translationFlags,
    language: Flags.string({ summary: 'the language to mark', helpValue: '<iso>', required: true }),
  }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'bounded',
    outputFields: statusFields,
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(TranslationMark)
    return onTranslation(this, flags, async (site) => {
      const status = await site.json<PageStatus>('POST', 'translation/page/mark', {
        page: args.page,
        language: flags.language,
      })
      for (const line of statusLines(status)) this.say(line)
      return status
    })
  }
}
