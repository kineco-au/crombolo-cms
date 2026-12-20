import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  type AnalyticsSetupView,
  printed,
  setupFields,
  withAnalytics,
} from '../../support/analytics.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** Puts a website left out back into counting (story 602). */
export default class AnalyticsPutBack extends BaseCommand {
  static override summary = 'count a website left out again'
  static override description = "Its pages carry the counting tool's script again."
  static override examples = [
    '<%= config.bin %> analytics put-back shop.example',
    '<%= config.bin %> analytics put-back shop.example --profile production -o json',
  ]
  static override args = {
    website: Args.string({
      required: true,
      description: 'the website, by its domain, name or key',
    }),
  }
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [whereField, ...setupFields],
    errors: ['auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(AnalyticsPutBack)
    return withAnalytics(flags, async (site) => {
      const view = await site.json<AnalyticsSetupView>('PUT', 'analytics/counting', {
        websites: { [args.website]: true },
      })
      return printed((line) => this.say(line), site.where(), view)
    })
  }
}
