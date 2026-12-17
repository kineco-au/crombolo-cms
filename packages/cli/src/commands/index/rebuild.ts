import { SEARCH_INDEXES, SearchIndex } from '@crombolo/data'
import { bootstrapDatabase, templatesIn } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { profileFlags } from '../../support/remote.ts'
import { siteNamed, withSearchIndexes } from '../../support/search-indexes.ts'
import { siteConfig } from '../../support/site.ts'

/**
 * The index lives in the database, so rebuilding it here rebuilds it for every
 * node: there is no copy per server to reach. Search keeps answering from the
 * old entries while each item is indexed again.
 */
export default class IndexRebuild extends BaseCommand {
  static override summary = 'index every item again, for every node: the index is in the database'
  static override description =
    'Search keeps answering while it runs. --queue-only queues everything and leaves the indexing to the running site, as --profile always does.'
  static override args = {
    index: Args.string({
      description: 'one index; both when not given',
      options: SEARCH_INDEXES.map((index) => index.name),
    }),
  }
  static override flags = {
    'queue-only': Flags.boolean({ summary: 'queue everything, and let the site index it' }),
    ...profileFlags,
  }
  static override audit = {
    category: 'system',
    action: 'RebuildIndex',
    entityType: 'Index',
  } as const
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'indexes', type: 'array', items: { type: 'string' } },
      { name: 'indexed', type: 'integer', description: 'items indexed here; 0 with --queue-only' },
      { name: 'queued', type: 'boolean' },
      {
        name: 'where',
        type: 'string',
        description: 'the site and environment, with --profile',
      },
    ],
    errors: ['usage', 'auth', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(IndexRebuild)
    const chosen = SEARCH_INDEXES.filter((index) => !args.index || index.name === args.index)
    this.auditKey = args.index
    if (siteNamed(flags)) {
      this.auditedElsewhere = true
      return withSearchIndexes(flags, async (site) => {
        const where = site.where()
        const { indexes } = await site.json<{ indexes: string[] }>(
          'POST',
          `search-indexes/rebuild${args.index ? `?index=${args.index}` : ''}`,
        )
        this.say(`  ${where}`)
        this.say(`  queued   ${indexes.join(', ')}: the running site indexes it`)
        return { where, indexes, indexed: 0, queued: true }
      })
    }
    const config = await siteConfig()
    const { db } = await bootstrapDatabase(config)
    try {
      const templates = templatesIn(config.componentsDir, 'type')
      const search = new SearchIndex(db, { hasTemplate: (type) => templates.has(type) })
      for (const index of chosen) await search.rebuild(index)
      const names = chosen.map((index) => index.name)
      if (flags['queue-only']) {
        this.say(`  queued   ${names.join(', ')}: the running site indexes it`)
        return { indexes: names, indexed: 0, queued: true }
      }
      let indexed = 0
      for (;;) {
        const batch = await search.indexQueued()
        if (batch === 0) break
        indexed += batch
        this.progress(`  indexed  ${indexed}`)
      }
      this.say(`  rebuilt  ${names.join(', ')}: ${indexed} item(s) indexed`)
      return { indexes: names, indexed, queued: false }
    } finally {
      await db.close()
    }
  }
}
