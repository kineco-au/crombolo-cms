import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { whereField } from '../../support/site-flags.ts'
import {
  jobArg,
  jobFlags,
  jobNamed,
  onTranslation,
  translationFlags,
  writeJobFile,
} from '../../support/translation.ts'

export default class TranslationExport extends BaseCommand {
  static override summary = 'a job as an XLIFF file, for a translator or their tool'
  static override examples = [
    '<%= config.bin %> translation export /about --to fr-FR --out about-fr.xlf',
    '<%= config.bin %> translation export 3f2a… --out about-fr.xlf',
  ]
  static override args = { job: jobArg() }
  static override flags = {
    ...translationFlags,
    ...jobFlags,
    out: Flags.string({ summary: 'the file to write', helpValue: '<file>', required: true }),
  }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'wrote', type: 'string' }],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(TranslationExport)
    return onTranslation(this, flags, async (site) => {
      const { id } = await jobNamed(site, args.job, flags.to)
      return { wrote: await writeJobFile(this, site, id, flags.out) }
    })
  }
}
