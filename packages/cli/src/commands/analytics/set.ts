import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import {
  type AnalyticsSetupView,
  printed,
  setupFields,
  toolOf,
  withAnalytics,
} from '../../support/analytics.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** Connects an analytics tool by its IDs (story 602). */
export default class AnalyticsSet extends BaseCommand {
  static override summary = 'connect an analytics tool, by the IDs it asks for'
  static override description = [
    'Each --value is one ID the tool asks for, by its name: `--value site=example.com` for Plausible, `--value measurement=G-ABC123DEF4 --value property=123456789` for Google Analytics. `analytics show` lists them. The first tool connected counts visits until `analytics count` chooses another.',
    'A tool’s key is never given here: it is read from the server’s environment, as the variable `analytics show` names: PLAUSIBLE_API_KEY for Plausible, GOOGLE_ANALYTICS_KEY for Google Analytics.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> analytics set --tool plausible --value site=harbourstone.example',
    '<%= config.bin %> analytics set --tool google-analytics --value measurement=G-ABC123DEF4 --value property=123456789',
    '<%= config.bin %> analytics set --value site=harbourstone.example --profile production',
  ]
  static override flags = {
    tool: Flags.string({
      summary: 'the tool, by its name: plausible or google-analytics; the only one when left out',
      helpValue: '<tool>',
    }),
    value: Flags.string({
      summary: 'one ID the tool asks for, as name=value',
      helpValue: '<name=value>',
      multiple: true,
      required: true,
    }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [whereField, ...setupFields],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(AnalyticsSet)
    const values: Record<string, string> = {}
    for (const pair of flags.value) {
      const at = pair.indexOf('=')
      if (at < 1) throw new CliError('usage', `--value ${pair} is not name=value.`)
      values[pair.slice(0, at).trim()] = pair.slice(at + 1).trim()
    }
    return withAnalytics(flags, async (site) => {
      const before = await site.json<AnalyticsSetupView>('GET', 'analytics/setup')
      const tool = toolOf(before, flags.tool)
      const unknown = Object.keys(values).filter((id) => !tool.fields.some((f) => f.id === id))
      if (unknown.length > 0)
        throw new CliError('usage', `${tool.name} asks for no ${unknown.join(', ')}.`, {
          hint: `It asks for ${tool.fields.map((f) => f.id).join(', ')}.${tool.secret ? ` Its ${tool.secret.label} is read from ${tool.secret.variable} in the server's environment.` : ''}`,
        })
      if (Object.values(values).every((value) => !value))
        throw new CliError('usage', `Give ${tool.name}'s IDs, or remove it with analytics clear.`)
      const view = await site.json<AnalyticsSetupView>(
        'PUT',
        `analytics/connections/${encodeURIComponent(tool.id)}`,
        { values: { ...tool.values, ...values } },
      )
      return printed((line) => this.say(line), site.where(), view)
    })
  }
}
