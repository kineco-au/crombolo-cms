import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { confirm } from '../../support/prompt.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'
import { withSearches } from '../../support/site-searches.ts'

/** Deletes every count of what visitors searched for (story 603). */
export default class SiteSearchesClear extends BaseCommand {
  static override summary = 'delete the counts of what visitors searched for'
  static override description =
    'Every phrase, in every language, for good. Counting goes on; `site-searches settings --count off` stops it. Asks first, unless --yes.'
  static override examples = [
    '<%= config.bin %> site-searches clear',
    '<%= config.bin %> site-searches clear --profile production --env production --yes',
  ]
  static override flags = {
    yes: Flags.boolean({ summary: "don't ask" }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    confirmationBypassArg: '--yes',
    outputFields: [
      whereField,
      { name: 'searches', type: 'integer', description: 'searches the deleted counts came to' },
    ],
    errors: ['auth', 'confirmation_required', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(SiteSearchesClear)
    return withSearches(flags, async (site) => {
      const where = site.where()
      this.say(`  ${where}`)
      if (!flags.yes)
        await confirm('  Delete every count of what visitors searched for? [y/N]', {
          bypass: '--yes',
        })
      const { searches } = await site.json<{ searches: number }>('DELETE', 'site-searches')
      this.say(`  cleared  ${searches} searches`)
      return { where, searches }
    })
  }
}
