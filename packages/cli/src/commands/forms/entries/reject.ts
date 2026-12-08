import { BaseCommand } from '../../../base.ts'
import { CliError } from '../../../errors.ts'
import { many } from '../../../support/flags.ts'
import { decideEntries } from '../../../support/form-entries.ts'
import { profileFlags } from '../../../support/remote.ts'
import { whereField } from '../../../support/site-flags.ts'

/** Rejects form entries by id, as Approvals does (story 542). */
export default class FormsEntriesReject extends BaseCommand {
  static override summary = 'reject form entries, by id'
  static override description =
    'A rejected entry runs nothing, and can be approved later. Each is in the audit log, as you.'
  static override examples = ['<%= config.bin %> forms entries reject --id 2c9f…']
  static override flags = {
    ...profileFlags,
    id: many("an entry's id; repeatable", '<id>'),
  }
  static override access = 'site' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      { name: 'decided', type: 'array', items: { type: 'object' } },
      { name: 'missing', type: 'array', items: { type: 'string' } },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(FormsEntriesReject)
    if (flags.id.length === 0) throw new CliError('usage', 'Name the entries with --id.')
    // The site's own routes audit each decision.
    this.auditedElsewhere = true
    return decideEntries(this, flags, 'rejected')
  }
}
