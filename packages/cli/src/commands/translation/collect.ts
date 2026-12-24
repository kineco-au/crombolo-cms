import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { acceptFlag } from '../../support/accept.ts'
import { whereField } from '../../support/site-flags.ts'
import {
  type JobDetail,
  jobArg,
  jobDetailFields,
  jobFlags,
  jobLines,
  jobNamed,
  needsService,
  onTranslation,
  translationFlags,
} from '../../support/translation.ts'

export default class TranslationCollect extends BaseCommand {
  static override summary = 'ask the translation service for a job now'
  static override description =
    'Asks the service the job was sent to now, rather than at its next try, and starts its day of tries again. What comes back goes into a workspace for review, as a file does. A service that has not finished says so; one that fails is named with why, and the job waits.'
  static override examples = [
    '<%= config.bin %> translation collect /about --to fr-FR',
    '<%= config.bin %> translation collect 3f2a…',
  ]
  static override args = { job: jobArg() }
  static override flags = { accept: acceptFlag, ...translationFlags, ...jobFlags }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'job', type: 'object', fields: jobDetailFields }],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(TranslationCollect)
    return onTranslation(this, flags, async (site) => {
      needsService(site)
      const { id } = await jobNamed(site, args.job, flags.to)
      const job = await site.json<JobDetail>(
        'POST',
        `translation/jobs/${encodeURIComponent(id)}/collect`,
        { wait: true },
      )
      for (const line of jobLines(job)) this.say(line)
      if (job.state === 'sent' && job.service?.failingSince)
        throw new CliError('unavailable', job.service.says, {
          hint: job.service.stopped
            ? 'It is no longer tried by itself: collect it again once the service answers.'
            : `It is tried again by itself${job.service.nextTry ? ` at ${job.service.nextTry}` : ''}.`,
        })
      return { job }
    })
  }
}
