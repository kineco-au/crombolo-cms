import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { websiteQuery, withAnalytics } from '../../support/analytics.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

interface Checked {
  ok: boolean
  counts: boolean
  reads: boolean
  failure?: string
  message: string
}

/** Asks the analytics tool whether its setup works (story 602). */
export default class AnalyticsCheck extends BaseCommand {
  static override summary = 'ask the analytics tool whether its setup works'
  static override description =
    'With a key, the tool is asked; without one, pages are counted and no figures can be read, which it says. Fails when the tool refuses the setup.'
  static override examples = [
    '<%= config.bin %> analytics check',
    '<%= config.bin %> analytics check --website shop.example --profile production',
  ]
  static override flags = {
    website: Flags.string({
      summary: 'one website, by its domain, name or key; every website when left out',
      helpValue: '<website>',
    }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'ok', type: 'boolean' },
      { name: 'counts', type: 'boolean', description: 'pages carry the tool’s script' },
      { name: 'reads', type: 'boolean', description: 'figures can be read' },
      { name: 'message', type: 'string' },
    ],
    errors: ['auth', 'conflict', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(AnalyticsCheck)
    return withAnalytics(flags, async (site) => {
      const where = site.where()
      const checked = await site.json<Checked>(
        'POST',
        `analytics/check${websiteQuery(flags.website)}`,
      )
      this.say(`  ${where}`)
      if (!checked.ok) throw new CliError('unavailable', checked.message)
      this.say(`  ${checked.message}`)
      return {
        where,
        ok: checked.ok,
        counts: checked.counts,
        reads: checked.reads,
        message: checked.message,
      }
    })
  }
}
