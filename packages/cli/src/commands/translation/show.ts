import { BaseCommand } from '../../base.ts'
import { whereField } from '../../support/site-flags.ts'
import {
  type JobDetail,
  jobArg,
  jobDetailFields,
  jobFlags,
  jobLines,
  jobNamed,
  onTranslation,
  translationFlags,
} from '../../support/translation.ts'

export default class TranslationShow extends BaseCommand {
  static override summary = 'a translation job, and what came back'
  static override examples = [
    '<%= config.bin %> translation show /about --to fr-FR',
    '<%= config.bin %> translation show 3f2a…',
  ]
  static override args = { job: jobArg() }
  static override flags = { ...translationFlags, ...jobFlags }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [whereField, { name: 'job', type: 'object', fields: jobDetailFields }],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(TranslationShow)
    return onTranslation(this, flags, async (site) => {
      const named = await jobNamed(site, args.job, flags.to)
      const job =
        named.detail ??
        (await site.json<JobDetail>('GET', `translation/jobs/${encodeURIComponent(named.id)}`))
      for (const line of jobLines(job)) this.say(line)
      return { job }
    })
  }
}
