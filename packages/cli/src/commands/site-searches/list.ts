import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'
import { withSearches } from '../../support/site-searches.ts'

interface Found {
  from: string
  to: string
  counting: boolean
  total: number
  searches: number
  others: number
  items: Array<{
    phrase: string
    culture: string
    times: number
    results: number
    filtered: boolean
  }>
}

/** What visitors search for (story 603), as Insights lists it. */
export default class SiteSearchesList extends BaseCommand {
  static override summary = 'what visitors search the site for, most first'
  static override description =
    'Each phrase with how often it was searched for and how many pages it last found. Nothing is kept of who searched, and what looks like an e-mail address or a long number is never kept. `crombolo search` searches the site itself.'
  static override examples = [
    '<%= config.bin %> site-searches list',
    '<%= config.bin %> site-searches list --nothing-found --from 2026-10-01',
    '<%= config.bin %> site-searches list --culture da-DK --profile production -o json',
  ]
  static override flags = {
    'nothing-found': Flags.boolean({ summary: 'only those that last found nothing' }),
    from: Flags.string({
      summary: 'the first day; 30 days up to the last when not given',
      helpValue: '<date>',
    }),
    to: Flags.string({ summary: 'the last day; today when not given', helpValue: '<date>' }),
    culture: Flags.string({ summary: 'only searches in this language', helpValue: '<iso>' }),
    text: Flags.string({ summary: 'only those with these words in them', helpValue: '<words>' }),
    skip: Flags.integer({ summary: 'phrases to pass over', min: 0, default: 0 }),
    take: Flags.integer({ summary: 'phrases to list', min: 1, max: 500, default: 50 }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'insights' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      { name: 'from', type: 'string' },
      { name: 'to', type: 'string' },
      { name: 'counting', type: 'boolean', description: 'whether searches are being counted' },
      { name: 'total', type: 'integer', description: 'phrases, on every page of the list' },
      { name: 'searches', type: 'integer' },
      { name: 'others', type: 'integer', description: 'searches whose words were not kept' },
      {
        name: 'items',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'phrase', type: 'string' },
            { name: 'culture', type: 'string' },
            { name: 'times', type: 'integer' },
            { name: 'results', type: 'integer', description: 'pages it last found' },
            {
              name: 'filtered',
              type: 'boolean',
              description: 'it found nothing only with a filter on',
            },
          ],
        },
      },
    ],
    errors: ['usage', 'auth', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(SiteSearchesList)
    const params = new URLSearchParams({ skip: String(flags.skip), take: String(flags.take) })
    for (const name of ['from', 'to', 'culture', 'text'] as const)
      if (flags[name]) params.set(name, flags[name])
    if (flags['nothing-found']) params.set('nothingFound', 'true')
    return withSearches(flags, async (site) => {
      const where = site.where()
      const { from, to, counting, total, searches, others, items } = await site.json<Found>(
        'GET',
        `site-searches?${params}`,
      )
      this.say(`  ${where}`)
      for (const item of items) {
        const found = item.results > 0 ? `${item.results} found` : 'nothing found'
        this.say(
          `  ${String(item.times).padStart(6)}  ${item.phrase}${item.culture ? `  ${item.culture}` : ''}  ${found}${item.filtered ? ', with a filter on' : ''}`,
        )
      }
      this.say(
        total === 0
          ? `  No searches from ${from} to ${to}.`
          : `\n  ${items.length} of ${total}, ${from} to ${to}`,
      )
      if (others > 0) this.say(`  ${others} more searches were counted without their words.`)
      if (!counting) this.say('  Searches are not being counted.')
      return { where, from, to, counting, total, searches, others, items }
    })
  }
}
