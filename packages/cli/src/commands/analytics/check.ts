import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { withAnalytics } from '../../support/analytics.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

interface Checked {
  tool: { id: string; name: string }
  ok: boolean
  counts: boolean
  reads: boolean
  failure?: string
  message: string
}

/** Asks an analytics tool whether its connection works (story 602). */
export default class AnalyticsCheck extends BaseCommand {
  static override summary = 'ask an analytics tool whether its connection works'
  static override description =
    'With its key set, the tool is asked; without one, it counts and no figures can be read, which it says. Fails when the tool refuses its key or IDs, and Settings marks it. Checks the tool counting visits unless --tool names another.'
  static override examples = [
    '<%= config.bin %> analytics check',
    '<%= config.bin %> analytics check --tool plausible --profile production',
  ]
  static override flags = {
    tool: Flags.string({
      summary:
        'the tool, by its name: plausible or google-analytics; the one counting when left out',
      helpValue: '<tool>',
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
      {
        name: 'tool',
        type: 'object',
        fields: [
          { name: 'id', type: 'string' },
          { name: 'name', type: 'string' },
        ],
      },
      { name: 'ok', type: 'boolean' },
      { name: 'counts', type: 'boolean', description: 'it is the tool counting visits' },
      { name: 'reads', type: 'boolean', description: 'figures can be read' },
      { name: 'message', type: 'string' },
    ],
    errors: ['auth', 'conflict', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(AnalyticsCheck)
    return withAnalytics(flags, async (site) => {
      const where = site.where()
      const query = flags.tool ? `?${new URLSearchParams({ tool: flags.tool })}` : ''
      const checked = await site.json<Checked>('POST', `analytics/check${query}`)
      this.say(`  ${where}`)
      if (!checked.ok) throw new CliError('unavailable', checked.message)
      this.say(`  ${checked.tool.name}: ${checked.message}`)
      const { tool, ok, counts, reads, message } = checked
      return { where, tool, ok, counts, reads, message }
    })
  }
}
