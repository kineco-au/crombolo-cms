import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  type AnalyticsSetupView,
  printed,
  setupFields,
  toolOf,
  withAnalytics,
} from '../../support/analytics.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** Chooses the connected tool that counts visits for every website (story 602). */
export default class AnalyticsCount extends BaseCommand {
  static override summary = 'choose the analytics tool that counts visits for every website'
  static override description =
    'One of the tools connected counts visits for every website but those left out, and gives the figures. Every website moves to it at once.'
  static override examples = [
    '<%= config.bin %> analytics count plausible',
    '<%= config.bin %> analytics count plausible --profile production -o json',
  ]
  static override args = {
    tool: Args.string({
      required: true,
      description: 'the tool, by its name: plausible or google-analytics',
    }),
  }
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [whereField, ...setupFields],
    errors: ['usage', 'auth', 'conflict', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(AnalyticsCount)
    return withAnalytics(flags, async (site) => {
      const tool = toolOf(await site.json<AnalyticsSetupView>('GET', 'analytics/setup'), args.tool)
      const view = await site.json<AnalyticsSetupView>('PUT', 'analytics/counting', {
        tool: tool.id,
      })
      return printed((line) => this.say(line), site.where(), view)
    })
  }
}
