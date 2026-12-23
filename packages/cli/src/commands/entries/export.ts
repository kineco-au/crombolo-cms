import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { needEntryReads, onFormEntries, writeEntriesCsv } from '../../support/form-entries.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** A form's entries as CSV (story 744). */
export default class EntriesExport extends BaseCommand {
  static override summary = "write a form's entries to a CSV file"
  static override description =
    'Every entry that matches, spam left out, as the back office downloads them: a column for each field, in the form’s order. A form with a sensitive field is refused without the permission to see it.'
  static override examples = [
    '<%= config.bin %> entries export tableBookings',
    '<%= config.bin %> entries export "Trade sign-up" --since 2026-12-01 --out trade.csv',
  ]
  static override args = {
    form: Args.string({
      required: true,
      description: 'the form, by its alias or the name its entries are under',
    }),
  }
  static override flags = {
    ...profileFlags,
    page: Flags.string({
      summary: 'only the entries sent from this page, or none',
      helpValue: '<path or key>',
    }),
    library: Flags.string({
      summary: 'only the entries that came through this Library form, or none',
      helpValue: '<name>',
    }),
    since: Flags.string({ summary: 'only entries from this time on', helpValue: '<time>' }),
    until: Flags.string({ summary: 'only entries up to this time', helpValue: '<time>' }),
    out: Flags.string({
      summary: "the file to write; the form's name and entries.csv without it",
      helpValue: '<file.csv>',
    }),
  }
  static override access = 'site' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      whereField,
      { name: 'out', type: 'string' },
      { name: 'entries', type: 'integer' },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'io', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(EntriesExport)
    return onFormEntries(this, flags, async (site) => {
      needEntryReads(site)
      const query = new URLSearchParams()
      for (const name of ['library', 'since', 'until'] as const)
        if (flags[name]) query.set(name, flags[name])
      if (flags.page) query.set('sentFrom', flags.page)
      const out = flags.out ?? `${args.form.replace(/[^\w-]+/g, '-')}-entries.csv`
      return { out, entries: await writeEntriesCsv(this, site, args.form, query, out) }
    })
  }
}
