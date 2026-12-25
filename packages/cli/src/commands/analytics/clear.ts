import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  type AnalyticsSetupView,
  printed,
  setupFields,
  toolOf,
  withAnalytics,
} from '../../support/analytics.ts'
import { confirm } from '../../support/prompt.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** Removes an analytics tool's IDs (story 602). */
export default class AnalyticsClear extends BaseCommand {
  static override summary = 'remove an analytics tool’s IDs, so it is no longer connected'
  static override description =
    'If it was the tool counting visits, pages stop counting until another is chosen with `analytics count`. Its key stays in the environment. Asks first, unless --yes.'
  static override examples = [
    '<%= config.bin %> analytics clear',
    '<%= config.bin %> analytics clear --tool plausible --yes',
  ]
  static override flags = {
    tool: Flags.string({
      summary: 'the tool, by its name: plausible or google-analytics; the only one when left out',
      helpValue: '<tool>',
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
    errors: ['usage', 'auth', 'confirmation_required', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(AnalyticsClear)
    return withAnalytics(flags, async (site) => {
      const tool = toolOf(await site.json<AnalyticsSetupView>('GET', 'analytics/setup'), flags.tool)
      if (!flags.yes)
        await confirm(`  Remove ${tool.name}'s IDs, so it is no longer connected? [y/N]`, {
          bypass: '--yes',
        })
      const view = await site.json<AnalyticsSetupView>(
        'DELETE',
        `analytics/connections/${encodeURIComponent(tool.id)}`,
      )
      return printed((line) => this.say(line), site.where(), view)
    })
  }
}
