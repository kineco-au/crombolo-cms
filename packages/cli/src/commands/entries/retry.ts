import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { needEntryRetries, onFormEntries } from '../../support/form-entries.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** Tries again what failed once an entry was decided, as the Inbox does (story 745). */
export default class EntriesRetry extends BaseCommand {
  static override summary = 'try again what failed once an entry was approved or rejected'
  static override description =
    'Runs that step alone, in the background, tried as often as it was the first time. `crombolo entries show` says what failed. It is in the audit log, as you.'
  static override examples = ['<%= config.bin %> entries retry 2c9f…']
  static override args = {
    id: Args.string({
      required: true,
      description: "the entry's id, from `crombolo entries list`",
    }),
  }
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [whereField, { name: 'id', type: 'string' }],
    errors: ['usage', 'auth', 'not_found', 'conflict', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(EntriesRetry)
    // The site's own route audits it.
    this.auditedElsewhere = true
    return onFormEntries(this, flags, async (site) => {
      needEntryRetries(site)
      const { id } = await site.json<{ id: string }>('POST', 'form-entries/retry', { id: args.id })
      this.say(`  ${id}  is being tried again`)
      return { id }
    })
  }
}
