import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { kindFlags } from '../../support/kinds.ts'
import { profileFlags } from '../../support/remote.ts'
import {
  fieldArgDescription,
  fieldJson,
  fieldLines,
  heldByWorkspace,
  sayAside,
  seoField,
  withSeo,
} from '../../support/seo.ts'
import { workspaceNamed } from '../../support/workspace-name.ts'

/** One site-wide search and sharing value saved, as the screen saves it (story 360). */
export default class SeoSet extends BaseCommand {
  static override summary = 'save a search and sharing value, here or on another site'
  static override description = [
    'indexable and sitemap take on or off. defaultImage takes a media item by its path or key, or an address beginning with / or http. notFoundPage takes a page by its path or key, used for every hostname and language, and so does holdingPage, the page visitors see while the site is upgraded. robotsTxt takes the rules, or --file to read them from a file.',
    "The value is saved in the site's database, and a running site uses it within ten seconds. A value every copy of the site should start with belongs in crombolo.config.ts.",
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> seo set titleSuffix " | Acme"',
    '<%= config.bin %> seo set indexable off',
    '<%= config.bin %> seo set default-image /Images/share.png',
    '<%= config.bin %> seo set notFoundPage /Home/Not-found',
    '<%= config.bin %> seo set holdingPage /Home/Back-soon',
    '<%= config.bin %> seo set robotsTxt --file robots.txt',
    '<%= config.bin %> seo set siteName "Acme" --profile production --workspace Rebrand',
  ]
  static override args = {
    field: Args.string({ required: true, description: fieldArgDescription }),
    value: Args.string({ description: 'its value' }),
  }
  static override flags = {
    file: Flags.string({
      summary: 'read the robots file from this file',
      helpValue: '<path>',
    }),
    ...profileFlags,
    ...kindFlags,
  }
  static override audit = {
    category: 'settings',
    action: 'Save',
    entityType: 'SeoSettings',
  } as const
  static override workspaceUse = 'asks' as const
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    stdoutSchema: {},
    errors: ['usage', 'auth', 'not_found', 'refused', 'io', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(SeoSet)
    const field = seoField(args.field)
    if (heldByWorkspace(field)) {
      const command = this.id ?? ''
      const named = workspaceNamed(flags, { reading: false, command, argv: this.argv })
      this.workIn(named)
      flags.workspace = named.workspace
    }
    if (flags.file !== undefined && field !== 'robotsTxt')
      this.fail('usage', '--file is only for robotsTxt.')
    if (flags.file !== undefined && args.value !== undefined)
      this.fail('usage', 'Give the robots file as a value or with --file, not both.')
    const value = flags.file !== undefined ? readFileSync(resolve(flags.file), 'utf8') : args.value
    if (value === undefined)
      this.fail(
        'usage',
        `seo set ${field} needs a value.`,
        `crombolo seo unset ${field} goes back to the configuration or the default.`,
      )
    this.auditKey = field
    return withSeo(this, flags, async (site) => {
      this.auditedElsewhere = site.hosted
      const done = await site.change(field, value)
      const where = site.where(done.workspace)
      this.say(where)
      for (const line of fieldLines(done.settings, field)) this.say(line)
      sayAside(this, done)
      return { where, ...fieldJson(done.settings, field) }
    })
  }
}
