import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { whereField } from '../../support/site-flags.ts'
import {
  type Job,
  jobFields,
  jobLine,
  onTranslation,
  translationFlags,
  writeJobFile,
} from '../../support/translation.ts'
import { positionals } from '../../support/tree.ts'

export default class TranslationSend extends BaseCommand {
  static override summary =
    'send pages or dictionary items to be translated, as a job for each language'
  static override description =
    'Only texts new or changed since they were last translated go, unless --all. `translation export` writes a job as a file, and `translation import` takes it back.'
  static override examples = [
    '<%= config.bin %> translation send /about --to fr-FR --to de-DE',
    '<%= config.bin %> translation send /about --to fr-FR --out about-fr.xlf',
    '<%= config.bin %> translation send /news --descendants --to fr-FR --name News',
    '<%= config.bin %> translation send --dictionary greeting --to fr-FR',
  ]
  static override strict = false
  static override usage = 'translation send [PAGE...] --to <iso>'
  static override args = {
    page: Args.string({
      description: 'a page: a path or a uuid; name several, separated by spaces',
    }),
  }
  static override flags = {
    ...translationFlags,
    to: Flags.string({
      summary: 'a language to translate into; each makes a job',
      helpValue: '<iso>',
      multiple: true,
      required: true,
    }),
    from: Flags.string({
      summary: 'the language to translate from; the default one when not given',
      helpValue: '<iso>',
    }),
    descendants: Flags.boolean({ summary: 'every page below them too', default: false }),
    dictionary: Flags.string({
      summary: 'a dictionary item, by its name',
      helpValue: '<name>',
      multiple: true,
    }),
    'all-dictionary': Flags.boolean({ summary: 'every dictionary item', default: false }),
    all: Flags.boolean({
      summary: 'every text, not only those new or changed since they were last translated',
      default: false,
    }),
    name: Flags.string({ summary: 'what to call the job' }),
    out: Flags.string({
      summary: 'write the job as an XLIFF file at once; for one language',
      helpValue: '<file>',
    }),
  }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      { name: 'jobs', type: 'array', items: { type: 'object', fields: jobFields } },
      { name: 'wrote', type: 'string', nullable: true, description: 'the file, with --out' },
      {
        name: 'skipped',
        type: 'array',
        description: 'what was not sent, and why',
        items: {
          type: 'object',
          fields: [
            { name: 'name', type: 'string' },
            { name: 'language', type: 'string' },
            { name: 'says', type: 'string' },
          ],
        },
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { argv, flags } = await this.parse(TranslationSend)
    const pages = positionals(argv)
    if (pages.length === 0 && !flags.dictionary?.length && !flags['all-dictionary'])
      this.fail('usage', 'Name a page, or --dictionary.')
    if (flags.out && new Set(flags.to.map((l) => l.toLowerCase())).size > 1)
      this.fail(
        'usage',
        '--out writes one job’s file: send one language with it.',
        '`translation export <page> --to <iso> --out <file>` writes each job’s file.',
      )
    return onTranslation(this, flags, async (site) => {
      const sent = await site.json<{
        jobs: Job[]
        skipped: Array<{ name: string; language: string; says: string }>
      }>('POST', 'translation/jobs', {
        pages,
        descendants: flags.descendants,
        dictionary: flags.dictionary ?? [],
        allDictionary: flags['all-dictionary'],
        to: flags.to,
        all: flags.all,
        ...(flags.from ? { from: flags.from } : {}),
        ...(flags.name ? { name: flags.name } : {}),
      })
      for (const job of sent.jobs) this.say(jobLine(job))
      for (const s of sent.skipped) this.say(`  not sent  ${s.name} (${s.language}): ${s.says}`)
      const [job] = sent.jobs
      const wrote = flags.out && job ? await writeJobFile(this, site, job.id, flags.out) : null
      return { ...sent, wrote }
    })
  }
}
