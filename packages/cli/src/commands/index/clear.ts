import { clearSiteSearch, SearchIndex, siteSearchState } from '@crombolo/data'
import { bootstrapDatabase, templatesIn } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { siteConfig } from '../../support/site.ts'

/** Site search emptied and filled again (story 588). Settings → Search reloads it without emptying it. */
export default class IndexClear extends BaseCommand {
  static override summary = 'empty what visitors search, and index every published page again'
  static override description =
    'Visitors find nothing until a page is indexed again. `index rebuild` keeps the old entries meanwhile. --queue-only leaves the indexing to the running site.'
  static override flags = {
    'queue-only': Flags.boolean({ summary: 'empty it, and let the site index it' }),
  }
  static override audit = {
    category: 'system',
    action: 'Clear',
    entityType: 'SiteSearch',
  } as const
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'pages', type: 'integer', description: 'pages visitors can find now' },
      { name: 'pending', type: 'integer', description: 'pages waiting to be indexed' },
    ],
  } as const

  async run() {
    const { flags } = await this.parse(IndexClear)
    const config = await siteConfig()
    const { db } = await bootstrapDatabase(config)
    try {
      await clearSiteSearch(db)
      this.say('  cleared  site search')
      if (!flags['queue-only']) {
        const templates = templatesIn(config.componentsDir, 'type')
        await new SearchIndex(db, { hasTemplate: (type) => templates.has(type) }).indexAll()
      }
      const { pages, pending } = await siteSearchState(db)
      this.say(
        flags['queue-only']
          ? `  queued   ${pending} page(s): the running site indexes them`
          : `  indexed  ${pages} page(s) visitors can find`,
      )
      return { pages, pending }
    } finally {
      await db.close()
    }
  }
}
