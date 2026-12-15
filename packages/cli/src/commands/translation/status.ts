import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  onTranslation,
  type PageStatus,
  statusFields,
  statusLines,
  translationFlags,
} from '../../support/translation.ts'

export default class TranslationStatus extends BaseCommand {
  static override summary = 'which languages of a page are behind the one it was written in'
  static override examples = [
    '<%= config.bin %> translation status /about',
    '<%= config.bin %> translation status /about --profile production -o json',
  ]
  static override args = {
    page: Args.string({ required: true, description: 'the page: a path or a uuid' }),
  }
  static override flags = { ...translationFlags }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: statusFields,
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(TranslationStatus)
    return onTranslation(this, flags, async (site) => {
      const status = await site.json<PageStatus>(
        'GET',
        `translation/page?page=${encodeURIComponent(args.page)}`,
      )
      for (const line of statusLines(status)) this.say(line)
      return status
    })
  }
}
