import { SEARCH_INDEXES, SearchIndex, siteSearchState } from '@crombolo/data'
import { bootstrapDatabase } from '@crombolo/server'
import { BaseCommand } from '../../base.ts'
import { siteConfig } from '../../support/site.ts'

export default class IndexList extends BaseCommand {
  static override summary =
    'the search indexes: what each holds, what is waiting to be indexed, and how a reload of site search is going'
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      {
        name: 'items',
        type: 'array',
        items: { type: 'object' },
        description: 'each with name, documents, fields, pending and healthy: nothing waiting',
      },
      {
        name: 'siteSearch',
        type: 'object',
        description:
          'provider; status: ready, reloading or down; pages visitors can find, null when not known; pending; and reload, the pages done and the total, null when none runs',
      },
    ],
  } as const

  async run() {
    await this.parse(IndexList)
    const { db } = await bootstrapDatabase(await siteConfig())
    try {
      const search = new SearchIndex(db)
      const items = []
      for (const index of SEARCH_INDEXES) {
        const stats = await search.stats(index)
        items.push({
          name: index.name,
          documents: stats.documentCount,
          fields: stats.fieldCount,
          pending: stats.pending,
          healthy: stats.pending === 0,
        })
      }
      for (const index of items)
        this.say(
          `  ${index.name.padEnd(14)} ${index.documents} item(s), ${index.fields} field(s)${index.pending > 0 ? `, ${index.pending} waiting` : ''}`,
        )
      const siteSearch = await siteSearchState(db)
      const { status, pages, reload } = siteSearch
      const progress = reload ? `${reload.done} of ${reload.total} page(s)` : undefined
      this.say(
        `  ${'site search'.padEnd(14)} ${
          status === 'down'
            ? `not responding${progress ? `, paused at ${progress}` : ''}`
            : `${status}, ${progress ?? `${pages} page(s) can be found`}`
        }`,
      )
      return { items, siteSearch }
    } finally {
      await db.close()
    }
  }
}
