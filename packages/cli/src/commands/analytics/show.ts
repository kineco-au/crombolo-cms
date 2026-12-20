import { BaseCommand } from '../../base.ts'
import {
  type AnalyticsSetupView,
  printed,
  setupFields,
  withAnalytics,
} from '../../support/analytics.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** The analytics tools a site has, the one that counts, and the websites (story 602). */
export default class AnalyticsShow extends BaseCommand {
  static override summary = 'the analytics tools this site has, and the one that counts visits'
  static override description =
    'Each tool’s IDs and whether it is connected, the environment variable its key is read from and whether it is set, the tool that counts visits, when it starts, and with several websites whether each is counted. A key is never shown.'
  static override examples = [
    '<%= config.bin %> analytics show',
    '<%= config.bin %> analytics show --profile production -o json',
  ]
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [whereField, ...setupFields],
    errors: ['auth', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(AnalyticsShow)
    return withAnalytics(flags, async (site) =>
      printed(
        (line) => this.say(line),
        site.where(),
        await site.json<AnalyticsSetupView>('GET', 'analytics/setup'),
      ),
    )
  }
}
