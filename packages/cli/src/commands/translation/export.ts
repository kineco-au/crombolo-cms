import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { here } from '../../support/describe.ts'
import { whereField } from '../../support/site-flags.ts'
import { onTranslation, translationFlags } from '../../support/translation.ts'

export default class TranslationExport extends BaseCommand {
  static override summary = 'a job as an XLIFF file, for a translator or their tool'
  static override examples = ['<%= config.bin %> translation export 3f2a… --out about-fr.xlf']
  static override args = {
    job: Args.string({ required: true, description: 'the job, by its id' }),
  }
  static override flags = {
    ...translationFlags,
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
      const { jsonOf } = await import('../../support/work-site.ts')
      const answer = await site.call('GET', `translation/jobs/${encodeURIComponent(args.job)}/file`)
      if (!answer.ok) await jsonOf(answer)
      await mkdir(dirname(resolve(flags.out)), { recursive: true })
      await writeFile(flags.out, await answer.text())
      this.say(`  wrote    ${here(flags.out)}`)
      return { wrote: here(flags.out) }
    })
  }
}
