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

export default class TranslationCancel extends BaseCommand {
  static override summary = 'cancel a job that has not come back'
  static override examples = [
    '<%= config.bin %> translation cancel /about --to fr-FR',
    '<%= config.bin %> translation cancel 3f2a…',
  ]
  static override args = { job: jobArg() }
  static override flags = { ...translationFlags, ...jobFlags }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'job', type: 'object', fields: jobDetailFields }],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(TranslationCancel)
    return onTranslation(this, flags, async (site) => {
      const { id } = await jobNamed(site, args.job, flags.to)
      const job = await site.json<JobDetail>(
        'POST',
        `translation/jobs/${encodeURIComponent(id)}/cancel`,
      )
      for (const line of jobLines(job)) this.say(line)
      return { job }
    })
  }
}
