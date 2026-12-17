import { searchIndexState } from '@crombolo/data'
import { bootstrapDatabase } from '@crombolo/server'
import { BaseCommand } from '../../base.ts'
import { profileFlags } from '../../support/remote.ts'
import { siteNamed, withSearchIndexes } from '../../support/search-indexes.ts'
import { siteConfig } from '../../support/site.ts'

type State = Awaited<ReturnType<typeof searchIndexState>>

export default class IndexList extends BaseCommand {
  static override summary =
    'the search indexes: what each holds and what answers it, what is waiting to be indexed, and how a reload of site search is going'
  static override examples = [
    '<%= config.bin %> index list',
    '<%= config.bin %> index list --profile production -o json',
  ]
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      {
        name: 'where',
        type: 'string',
        description: 'the site and environment, with --profile',
      },
      {
        name: 'items',
        type: 'array',
        items: { type: 'object' },
        description:
          'each with name; provider, what answers it, and answering, whether it responds; documents and fields, null when not known; pending; and healthy: answering, with nothing waiting',
      },
      {
        name: 'siteSearch',
        type: 'object',
        description:
          'provider; status: ready, reloading, setting-up (no index yet to search) or down; pages visitors can find, null when not known; pending; and reload, the pages done and the total, null when none runs',
      },
    ],
    errors: ['auth', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(IndexList)
    if (siteNamed(flags))
      return withSearchIndexes(flags, async (site) => {
        const where = site.where()
        this.say(`  ${where}`)
        return { where, ...this.#said(await site.json<State>('GET', 'search-indexes')) }
      })
    const { db } = await bootstrapDatabase(await siteConfig())
    try {
      return this.#said(await searchIndexState(db))
    } finally {
      await db.close()
    }
  }

  #said(state: State): State {
    for (const index of state.items)
      this.say(
        `  ${index.name.padEnd(14)} ${
          index.answering
            ? `${index.documents} item(s), ${index.fields} field(s)`
            : 'not responding'
        }${index.pending > 0 ? `, ${index.pending} waiting` : ''}  (${index.provider})`,
      )
    const { status, pages, reload, provider } = state.siteSearch
    const progress = reload ? `${reload.done} of ${reload.total} page(s)` : undefined
    this.say(
      `  ${'site search'.padEnd(14)} ${
        status === 'down'
          ? `not responding${progress ? `, paused at ${progress}` : ''}`
          : status === 'setting-up'
            ? `setting up${progress ? `, ${progress}` : ''}`
            : `${status}, ${progress ?? `${pages} page(s) can be found`}`
      }  (${provider})`,
    )
    return state
  }
}
