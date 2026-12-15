import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { whereField } from '../../support/site-flags.ts'
import {
  type Job,
  jobFields,
  jobLine,
  onTranslation,
  translationFlags,
} from '../../support/translation.ts'

export default class TranslationList extends BaseCommand {
  static override summary = 'the translation jobs you may open, newest first'
  static override examples = [
    '<%= config.bin %> translation list',
    '<%= config.bin %> translation list --open -o json',
  ]
  static override flags = {
    ...translationFlags,
    open: Flags.boolean({ summary: 'only jobs not done or cancelled', default: false }),
  }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      { name: 'jobs', type: 'array', items: { type: 'object', fields: jobFields } },
    ],
    errors: ['usage', 'auth', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(TranslationList)
    return onTranslation(this, flags, async (site) => {
      const { items } = await site.json<{ items: Job[] }>('GET', 'translation/jobs')
      const jobs = items.filter((j) => !flags.open || j.state === 'sent' || j.state === 'review')
      for (const job of jobs) this.say(jobLine(job))
      if (jobs.length === 0) this.say('  No translation jobs.')
      return { jobs }
    })
  }
}
