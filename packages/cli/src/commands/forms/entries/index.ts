import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import {
  entriesFound,
  onFormEntries,
  type ShownEntry,
  sayDeprecated,
  writeEntriesCsv,
} from '../../../support/form-entries.ts'
import { profileFlags } from '../../../support/remote.ts'
import { whereField } from '../../../support/site-flags.ts'

/** A form's entries (story 243). */
export default class FormsEntries extends BaseCommand {
  static override summary =
    'deprecated: use `crombolo entries list`, or `crombolo entries export` for a CSV'
  static override description =
    'Newest first, spam left out and sensitive answers hidden. --csv writes every entry that matches, as the back office downloads them.'
  static override examples = [
    '<%= config.bin %> forms entries contact',
    '<%= config.bin %> forms entries contact --since 2026-11-01 --csv contact.csv',
    '<%= config.bin %> forms entries contact --library "Contact us" --profile riverside --env production',
  ]
  static override args = {
    form: Args.string({ required: true, description: 'the form, by its alias' }),
  }
  static override flags = {
    ...profileFlags,
    library: Flags.string({
      summary: 'only the entries that came through this Library form, or none',
      helpValue: '<name>',
    }),
    since: Flags.string({ summary: 'only entries from this time on', helpValue: '<time>' }),
    until: Flags.string({ summary: 'only entries up to this time', helpValue: '<time>' }),
    state: Flags.string({
      summary: 'only entries in this state',
      options: ['submitted', 'approved', 'rejected'],
    }),
    csv: Flags.string({ summary: 'write them as CSV to this file instead', helpValue: '<file>' }),
    skip: Flags.integer({ summary: 'entries to pass over', default: 0, min: 0 }),
    take: Flags.integer({ summary: 'entries to list', default: 100, min: 1, max: 1000 }),
  }
  static override access = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      whereField,
      { name: 'form', type: 'object' },
      { name: 'total', type: 'integer' },
      { name: 'items', type: 'array', items: { type: 'object' } },
      { name: 'csv', type: 'string', nullable: true },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'io', 'unavailable'],
    stability: 'deprecated',
  } as const

  async run() {
    const { args, flags } = await this.parse(FormsEntries)
    sayDeprecated(this, flags.csv ? 'entries export' : 'entries list')
    return onFormEntries(this, flags, async (site) => {
      const query = new URLSearchParams()
      if (flags.library) query.set('library', flags.library)
      if (flags.since) query.set('since', flags.since)
      if (flags.until) query.set('until', flags.until)
      const form = encodeURIComponent(args.form)
      if (flags.csv) {
        const rows = await writeEntriesCsv(this, site, args.form, query, flags.csv)
        return { form: { alias: args.form }, total: rows, items: [], csv: flags.csv }
      }
      if (flags.state) query.set('state', flags.state)
      query.set('skip', String(flags.skip))
      query.set('take', String(flags.take))
      const found = await site.json<{
        form: { alias: string; name: string; key: string }
        total: number
        items: ShownEntry[]
      }>('GET', `form-entries/${form}?${query}`)
      entriesFound(this, found)
      return { form: found.form, total: found.total, items: found.items, csv: null }
    })
  }
}
