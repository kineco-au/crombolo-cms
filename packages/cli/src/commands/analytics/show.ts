import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  type AnalyticsSetupView,
  setupFields,
  setupLines,
  websiteQuery,
  withAnalytics,
} from '../../support/analytics.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** The analytics tool a site counts visits with (story 602). */
export default class AnalyticsShow extends BaseCommand {
  static override summary = 'the analytics tool this site counts visits with, and its setup'
  static override description =
    'The tool, what its setup gives and where it was given: in Settings, the environment or crombolo.config.ts. A key is never shown, only whether one is kept. --website shows one website’s own.'
  static override examples = [
    '<%= config.bin %> analytics show',
    '<%= config.bin %> analytics show --website harbourstone.example --profile production -o json',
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
    outputFields: [whereField, ...setupFields],
    errors: ['auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(AnalyticsShow)
    return withAnalytics(flags, async (site) => {
      const where = site.where()
      const view = await site.json<AnalyticsSetupView>(
        'GET',
        `analytics/setup${websiteQuery(flags.website)}`,
      )
      this.say(`  ${where}`)
      for (const line of setupLines(view)) this.say(line)
      return { where, ...view }
    })
  }
}
