import { readFile } from 'node:fs/promises'
import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { whereField } from '../../support/site-flags.ts'
import {
  type JobDetail,
  jobDetailFields,
  jobLines,
  onTranslation,
  translationFlags,
} from '../../support/translation.ts'

export default class TranslationImport extends BaseCommand {
  static override summary = 'take a translated file back, into a workspace for review'
  static override description =
    'Opens a workspace holding the translation as drafts. Nothing reaches the site until it is merged, with `workspace merge`.'
  static override examples = ['<%= config.bin %> translation import 3f2a… about-fr.xlf']
  static override args = {
    job: Args.string({ required: true, description: 'the job, by its id' }),
    file: Args.string({ required: true, description: 'the translated XLIFF file' }),
  }
  static override flags = { ...translationFlags }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'job', type: 'object', fields: jobDetailFields }],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(TranslationImport)
    const file = await readFile(args.file, 'utf8').catch(() =>
      this.fail('not_found', `There is no file ${args.file}.`),
    )
    return onTranslation(this, flags, async (site) => {
      const job = await site.json<JobDetail>(
        'POST',
        `translation/jobs/${encodeURIComponent(args.job)}/file`,
        { file },
      )
      for (const line of jobLines(job)) this.say(line)
      return { job }
    })
  }
}
