import { readFile } from 'node:fs/promises'
import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { whereField } from '../../support/site-flags.ts'
import {
  type JobDetail,
  jobDetailFields,
  jobFlags,
  jobLines,
  jobNamed,
  onTranslation,
  optionalJobArg,
  takeFile,
  translationFlags,
} from '../../support/translation.ts'

export default class TranslationImport extends BaseCommand {
  static override summary = 'take a translated file back, into a workspace for review'
  static override description =
    'The file says which job it is for; a job named before it must be the same one. Opens a workspace holding the translation as drafts. Nothing reaches the site until that is published, with `translation merge`.'
  static override examples = [
    '<%= config.bin %> translation import about-fr.xlf',
    '<%= config.bin %> translation import /about about-fr.xlf --to fr-FR',
    '<%= config.bin %> translation import 3f2a… about-fr.xlf',
  ]
  static override usage = 'translation import [JOB] FILE [--to <iso>]'
  static override args = {
    job: optionalJobArg(),
    file: Args.string({ description: 'the translated XLIFF file' }),
  }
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
    const { args, flags } = await this.parse(TranslationImport)
    // With one argument it is the file, and the file names its job.
    const [named, path] = args.file === undefined ? [undefined, args.job] : [args.job, args.file]
    if (path === undefined) this.fail('usage', 'Name the translated file.')
    if (named === undefined && flags.to)
      this.fail('usage', 'Name the page whose job it is, before the file.')
    const file = await readFile(path, 'utf8').catch(() =>
      this.fail('not_found', `There is no file ${path}.`),
    )
    return onTranslation(this, flags, async (site) => {
      const job = named
        ? await site.json<JobDetail>(
            'POST',
            `translation/jobs/${encodeURIComponent((await jobNamed(site, named, flags.to)).id)}/file`,
            { file },
          )
        : await takeFile(site, file)
      for (const line of jobLines(job)) this.say(line)
      return { job }
    })
  }
}
