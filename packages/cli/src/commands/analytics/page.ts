import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { withAnalytics } from '../../support/analytics.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

interface Share {
  name: string
  visitors: number
}

interface PageFigures {
  page: { key: string; name: string | null }
  tool: string
  days: number
  period: { from: string; to: string }
  before: { from: string; to: string }
  published: boolean
  reads: boolean
  needs?: string | null
  cultures?: string[]
  addresses?: Array<{ host?: string; path: string; culture: string | null; until?: string }>
  figures?: {
    views: number
    visitors: number
    before: { views: number; visitors: number }
    days?: Array<{ day: string; views: number }>
    sources?: Share[]
    devices?: Share[]
    note?: string
  } | null
  askedAt?: string | null
  problem?: { failure: string; message: string } | null
}

const change = (now: number, before: number) =>
  before ? `${now >= before ? '+' : ''}${Math.round(((now - before) / before) * 100)}%` : 'new'

/** A page's figures, as its Analytics tab shows them (story 602). */
export default class AnalyticsPage extends BaseCommand {
  static override summary = "a page's views and visitors, against the period before"
  static override description =
    'For the days up to yesterday, from every address the page has had: in each language, on each domain, and before it was renamed. --culture keeps to one language. Asked of the tool at most every 15 minutes; when it does not answer, the last figures kept are given with their time.'
  static override examples = [
    '<%= config.bin %> analytics page /bottlings/neap-tide',
    '<%= config.bin %> analytics page 7d9c…-uuid --days 90 --culture es -o json',
  ]
  static override args = {
    page: Args.string({
      required: true,
      description: 'the page: the path it is published at, or its uuid',
    }),
  }
  static override flags = {
    days: Flags.string({
      summary: 'the days, up to yesterday',
      options: ['7', '30', '90'],
      default: '30',
    }),
    culture: Flags.string({ summary: 'one language, by its code', helpValue: '<iso>' }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'pages' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      whereField,
      {
        name: 'page',
        type: 'object',
        fields: [
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string', nullable: true },
        ],
      },
      { name: 'tool', type: 'string' },
      { name: 'period', type: 'object' },
      { name: 'before', type: 'object', description: 'the period compared with' },
      { name: 'published', type: 'boolean' },
      { name: 'reads', type: 'boolean', description: 'whether figures can be read' },
      { name: 'addresses', type: 'array', description: 'what the figures cover' },
      { name: 'figures', type: 'object', nullable: true },
      { name: 'askedAt', type: 'string', nullable: true, description: 'when the tool was asked' },
      {
        name: 'problem',
        type: 'object',
        nullable: true,
        description: 'why the figures may be old, or missing',
      },
    ],
    errors: ['usage', 'auth', 'conflict', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(AnalyticsPage)
    const query = new URLSearchParams({ page: args.page, days: String(flags.days) })
    if (flags.culture) query.set('culture', flags.culture)
    return withAnalytics(flags, async (site) => {
      const where = site.where()
      const found = await site.json<PageFigures>('GET', `analytics/page?${query}`)
      this.say(`  ${where}`)
      this.say(`  ${found.page.name ?? found.page.key}  ${found.period.from} to ${found.period.to}`)
      if (!found.published) this.say('  This page has not been published.')
      else if (!found.reads) this.say(`  ${found.needs ?? 'Figures need an API key'}.`)
      else {
        const figures = found.figures
        if (found.problem) this.say(`  ${found.problem.message}`)
        if (figures) {
          this.say(`  views     ${figures.views}  (${change(figures.views, figures.before.views)})`)
          this.say(
            `  visitors  ${figures.visitors}  (${change(figures.visitors, figures.before.visitors)})`,
          )
          for (const [name, shares] of [
            ['from', figures.sources],
            ['devices', figures.devices],
          ] as const)
            if (shares?.length)
              this.say(
                `  ${name.padEnd(9)} ${shares.map((s) => `${s.name} ${s.visitors}`).join(', ')}`,
              )
          if (figures.note) this.say(`  ${figures.note}`)
          if (found.askedAt) this.say(`  from ${found.tool}, ${found.askedAt}`)
        }
        for (const a of found.addresses ?? [])
          this.say(`    ${a.host ?? ''}${a.path}${a.until ? `  (until ${a.until})` : ''}`)
      }
      return {
        where,
        page: found.page,
        tool: found.tool,
        period: found.period,
        before: found.before,
        published: found.published,
        reads: found.reads,
        addresses: found.addresses ?? [],
        figures: found.figures ?? null,
        askedAt: found.askedAt ?? null,
        problem: found.problem ?? null,
      }
    })
  }
}
