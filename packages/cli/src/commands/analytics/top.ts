import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { withAnalytics } from '../../support/analytics.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

interface Row {
  host?: string
  path: string
  views: number
  visitors: number
  viewsBefore: number
}

interface Top {
  period: { from: string; to: string }
  reads: boolean
  needs?: string | null
  pages: Array<Row & { key: string; name: string; culture: string | null }>
  others: Row[] | null
  askedAt?: string | null
  problem?: { failure: string; message: string } | null
}

/** The most viewed pages, as Insights lists them (story 602). */
export default class AnalyticsTop extends BaseCommand {
  static override summary = 'the most viewed pages for a period'
  static override description =
    'Most first, for the days up to yesterday, leaving out pages you may not open. Addresses that are no page, such as a product’s, are listed apart to whoever may open every page.'
  static override examples = [
    '<%= config.bin %> analytics top',
    '<%= config.bin %> analytics top --days 7 --website shop.example --profile production -o json',
  ]
  static override flags = {
    days: Flags.string({
      summary: 'the days, up to yesterday',
      options: ['7', '30', '90'],
      default: '30',
    }),
    take: Flags.integer({ summary: 'pages to list', min: 1, max: 100, default: 25 }),
    website: Flags.string({
      summary: 'one website, by its domain, name or key; every website when left out',
      helpValue: '<website>',
    }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'insights' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      { name: 'period', type: 'object' },
      { name: 'reads', type: 'boolean', description: 'whether figures can be read' },
      {
        name: 'pages',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'key', type: 'string' },
            { name: 'name', type: 'string' },
            { name: 'path', type: 'string' },
            { name: 'views', type: 'integer' },
            { name: 'visitors', type: 'integer' },
            { name: 'viewsBefore', type: 'integer', description: 'views in the period before' },
          ],
        },
      },
      { name: 'others', type: 'array', nullable: true, description: 'addresses that are no page' },
      { name: 'askedAt', type: 'string', nullable: true },
      { name: 'problem', type: 'object', nullable: true },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(AnalyticsTop)
    const query = new URLSearchParams({ days: String(flags.days), take: String(flags.take) })
    if (flags.website) query.set('website', flags.website)
    return withAnalytics(flags, async (site) => {
      const where = site.where()
      const found = await site.json<Top>('GET', `analytics/top?${query}`)
      this.say(`  ${where}`)
      if (!found.reads) this.say(`  ${found.needs ?? 'Figures need an API key'}.`)
      if (found.problem) this.say(`  ${found.problem.message}`)
      for (const p of found.pages)
        this.say(`  ${String(p.views).padStart(7)}  ${p.name}  ${p.path}`)
      for (const o of found.others ?? [])
        this.say(`  ${String(o.views).padStart(7)}  ${o.host ?? ''}${o.path}`)
      if (found.reads && found.pages.length === 0 && !found.others?.length)
        this.say(`  No views from ${found.period.from} to ${found.period.to}.`)
      return {
        where,
        period: found.period,
        reads: found.reads,
        pages: found.pages,
        others: found.others,
        askedAt: found.askedAt ?? null,
        problem: found.problem ?? null,
      }
    })
  }
}
