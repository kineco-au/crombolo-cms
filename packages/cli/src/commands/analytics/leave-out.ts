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

/** Leaves a website out of counting (story 602). */
export default class AnalyticsLeaveOut extends BaseCommand {
  static override summary = 'leave a website out, so none of its pages count visits'
  static override description =
    'Its pages carry no script, and their Analytics tabs show no figures. Only a site with more than one website can leave one out; `analytics put-back` counts it again.'
  static override examples = [
    '<%= config.bin %> analytics leave-out shop.example',
    '<%= config.bin %> analytics leave-out shop.example --profile production -o json',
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
    errors: ['auth', 'conflict', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(AnalyticsLeaveOut)
    return withAnalytics(flags, async (site) => {
      const view = await site.json<AnalyticsSetupView>('PUT', 'analytics/counting', {
        websites: { [args.website]: false },
      })
      return printed((line) => this.say(line), site.where(), view)
    })
  }
}
