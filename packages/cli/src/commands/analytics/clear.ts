import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  type AnalyticsSetupView,
  setupFields,
  setupLines,
  websiteQuery,
  withAnalytics,
} from '../../support/analytics.ts'
import { confirm } from '../../support/prompt.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** Removes the analytics setup, or a website's own (story 602). */
export default class AnalyticsClear extends BaseCommand {
  static override summary = 'remove the analytics setup, so pages stop counting visits'
  static override description =
    'Its key goes with it. With --website, that website goes back to the setup for every website. Asks first, unless --yes.'
  static override examples = [
    '<%= config.bin %> analytics clear',
    '<%= config.bin %> analytics clear --website shop.example --yes',
  ]
  static override flags = {
    website: Flags.string({
      summary: 'one website, by its domain, name or key; every website when left out',
      helpValue: '<website>',
    }),
    yes: Flags.boolean({ summary: "don't ask" }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [whereField, ...setupFields],
    errors: ['auth', 'confirmation_required', 'conflict', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(AnalyticsClear)
    return withAnalytics(flags, async (site) => {
      const where = site.where()
      this.say(`  ${where}`)
      if (!flags.yes)
        await confirm(
          flags.website
            ? `  Remove ${flags.website}'s own analytics setup? [y/N]`
            : '  Remove the analytics setup, so pages stop counting visits? [y/N]',
          { bypass: '--yes' },
        )
      const view = await site.json<AnalyticsSetupView>(
        'DELETE',
        `analytics/setup${websiteQuery(flags.website)}`,
      )
      for (const line of setupLines(view)) this.say(line)
      return { where, ...view }
    })
  }
}
