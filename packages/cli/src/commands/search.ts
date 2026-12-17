import { countsAsked, publishedRange, tagPairs } from '@crombolo/core'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../base.ts'
import { CliError } from '../errors.ts'
import { profileFlags } from '../support/remote.ts'
import { whereField } from '../support/site-flags.ts'

interface Found {
  total: number
  items: Array<{ id: string; name: string; url: string; contentType: string; excerpt: string }>
  counts?: Record<string, Array<{ value: string; count: number }>>
}

/** Site search as a visitor gets it (stories 140 and 588). */
export default class Search extends BaseCommand {
  static override summary = 'search the published site, as a visitor who is not signed in does'
  static override description =
    'Every word must be in a page, by the start of a word; best match first. Pages kept for members are left out and not counted. `content find` searches the drafts instead.'
  static override examples = [
    '<%= config.bin %> search "harbour lights"',
    '<%= config.bin %> search harbour --type newsPage --tag topics=Ferries --from 2026-10-01',
    '<%= config.bin %> search harbour --profile production -o json',
  ]
  static override args = {
    query: Args.string({ required: true, description: 'the words to search for' }),
  }
  static override flags = {
    type: Flags.string({
      summary: 'only pages of this type, by alias',
      helpValue: '<alias>',
      multiple: true,
    }),
    tag: Flags.string({
      summary:
        'only pages with this tag; any of several for one property, and one for each property',
      helpValue: '<property>=<value>',
      multiple: true,
    }),
    from: Flags.string({ summary: 'last published on or after', helpValue: '<date>' }),
    to: Flags.string({ summary: 'last published on or before', helpValue: '<date>' }),
    count: Flags.string({
      summary:
        'count the matches by `type`, a Tags property, or publish dates as `published:2026-01-01..2026-03-31`, where the search provider can',
      helpValue: '<type|property|dates>',
      multiple: true,
    }),
    culture: Flags.string({
      summary: 'the language searched; the default one when not given',
      helpValue: '<iso>',
    }),
    skip: Flags.integer({ summary: 'results to pass over', min: 0, default: 0 }),
    take: Flags.integer({ summary: 'results to list', min: 1, max: 100, default: 10 }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      { name: 'total', type: 'integer' },
      {
        name: 'items',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'id', type: 'string' },
            { name: 'name', type: 'string' },
            { name: 'url', type: 'string' },
            { name: 'contentType', type: 'string' },
            { name: 'excerpt', type: 'string' },
          ],
        },
      },
    ],
    errors: ['usage', 'auth', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(Search)
    if (!args.query.trim()) throw new CliError('usage', 'Say what to search for.')
    if (!tagPairs(flags.tag ?? []))
      throw new CliError('usage', 'Each --tag must be <property>=<value>.')
    const { problem } = publishedRange(flags.from, flags.to)
    if (problem) throw new CliError('usage', `--${problem} must be a date, such as 2026-10-01.`)
    const counted = countsAsked(flags.count ?? [])
    if (counted.problem) throw new CliError('usage', counted.problem)
    const params = new URLSearchParams({
      term: args.query,
      skip: String(flags.skip),
      take: String(flags.take),
    })
    for (const name of ['type', 'tag', 'count'] as const)
      for (const value of flags[name] ?? []) params.append(name, value)
    for (const name of ['from', 'to', 'culture'] as const)
      if (flags[name]) params.set(name, flags[name])

    // Loaded as the command runs, so declaring it loads no site package.
    const { workSite } = await import('../support/work-site.ts')
    const site = await workSite(flags)
    try {
      if (!site.offers('site-search'))
        throw new CliError(
          'refused',
          'This site needs a newer crombolo to be searched from the command line.',
          { hint: `${site.site} has to be upgraded first.` },
        )
      const where = site.where()
      this.say(`  ${where}`)
      const found = await site.json<Found>('GET', `site-search?${params}`)
      for (const item of found.items) {
        this.say(`  ${item.name}  ${item.contentType}  ${item.url}`)
        if (item.excerpt) this.say(`    ${item.excerpt}`)
      }
      for (const [by, counts] of Object.entries(found.counts ?? {}))
        this.say(`  by ${by}: ${counts.map((c) => `${c.value} ${c.count}`).join(', ')}`)
      this.say(
        found.total === 0 ? '  No pages match.' : `\n  ${found.items.length} of ${found.total}`,
      )
      return { where, ...found }
    } finally {
      await site.close()
    }
  }
}
