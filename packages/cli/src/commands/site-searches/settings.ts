import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'
import { type SearchesState, withSearches } from '../../support/site-searches.ts'

const SAID = {
  backoffice: 'saved here',
  config: "from the site's configuration",
  default: 'default',
} as const

/** Whether visitors' searches are counted and for how long they are kept (story 603). */
export default class SiteSearchesSettings extends BaseCommand {
  static override summary = 'whether visitors’ searches are counted, and how long they are kept'
  static override description =
    'Shows both, or changes those given. `default` goes back to the site’s configuration.'
  static override examples = [
    '<%= config.bin %> site-searches settings',
    '<%= config.bin %> site-searches settings --count off',
    '<%= config.bin %> site-searches settings --keep-months 6',
  ]
  static override flags = {
    count: Flags.string({ summary: 'count them', options: ['on', 'off', 'default'] }),
    'keep-months': Flags.string({
      summary: 'months to keep them, 0 for always, or default',
      helpValue: '<months>',
    }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'countSearches', type: 'boolean' },
      { name: 'keepSearchesMonths', type: 'integer' },
      {
        name: 'sources',
        type: 'object',
        fields: [
          { name: 'countSearches', type: 'string', enum: ['backoffice', 'config', 'default'] },
          { name: 'keepSearchesMonths', type: 'string', enum: ['backoffice', 'config', 'default'] },
        ],
      },
    ],
    errors: ['usage', 'auth', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(SiteSearchesSettings)
    const months = flags['keep-months']
    if (months !== undefined && months !== 'default' && !/^\d{1,4}$/.test(months))
      throw new CliError('usage', '--keep-months must be a whole number, or default.')
    const changes = {
      ...(flags.count === undefined
        ? {}
        : { countSearches: flags.count === 'default' ? null : flags.count === 'on' }),
      ...(months === undefined
        ? {}
        : { keepSearchesMonths: months === 'default' ? null : Number(months) }),
    }
    return withSearches(flags, async (site) => {
      const where = site.where()
      const { effective, sources } =
        Object.keys(changes).length > 0
          ? await site.json<SearchesState>('PUT', 'site-searches/settings', changes)
          : await site.json<SearchesState>('GET', 'site-searches/settings')
      this.say(`  ${where}`)
      this.say(
        `  searches   ${effective.countSearches ? 'counted' : 'not counted'}  (${SAID[sources.countSearches]})`,
      )
      this.say(
        `  kept for   ${effective.keepSearchesMonths === 0 ? 'always' : `${effective.keepSearchesMonths} months`}  (${SAID[sources.keepSearchesMonths]})`,
      )
      return { where, ...effective, sources }
    })
  }
}
