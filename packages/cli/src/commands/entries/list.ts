import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  entriesFound,
  entryLine,
  needEntryReads,
  onFormEntries,
  type ShownEntry,
} from '../../support/form-entries.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** What visitors sent (story 744). */
export default class EntriesList extends BaseCommand {
  static override summary = "the entries visitors sent: every form's, or one form's"
  static override description =
    'Newest first, spam left out. No list holds a sensitive answer: `crombolo entries show <id>` gives them to someone who may see them.'
  static override examples = [
    '<%= config.bin %> entries list',
    '<%= config.bin %> entries list tableBookings --state submitted',
    '<%= config.bin %> entries list tableBookings --page /Home/Contact',
    '<%= config.bin %> entries list "Trade sign-up" --search lovelace --profile riverside --env production',
  ]
  static override args = {
    form: Args.string({
      description: 'the form, by its alias or the name its entries are under',
    }),
  }
  static override flags = {
    ...profileFlags,
    state: Flags.string({
      summary: 'only entries in this state',
      options: ['submitted', 'approved', 'rejected'],
    }),
    language: Flags.string({
      summary: 'only entries filled in in this language',
      helpValue: '<iso>',
    }),
    page: Flags.string({
      summary: 'only the entries sent from this page, or none',
      helpValue: '<path or key>',
    }),
    library: Flags.string({
      summary: 'only the entries that came through this Library form, or none',
      helpValue: '<name>',
    }),
    search: Flags.string({ summary: 'only entries whose answers say this', helpValue: '<text>' }),
    since: Flags.string({ summary: 'only entries from this time on', helpValue: '<time>' }),
    until: Flags.string({ summary: 'only entries up to this time', helpValue: '<time>' }),
    spam: Flags.boolean({ summary: 'include those marked as spam' }),
    skip: Flags.integer({ summary: 'entries to pass over', default: 0, min: 0 }),
    take: Flags.integer({ summary: 'entries to list', default: 100, min: 1, max: 1000 }),
  }
  static override access = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    pagination: { style: 'offset', offsetArg: '--skip', limitArg: '--take' },
    outputFields: [
      whereField,
      {
        name: 'form',
        type: 'object',
        nullable: true,
        description: 'its alias, name and key; null for every form',
      },
      { name: 'total', type: 'integer' },
      {
        name: 'items',
        type: 'array',
        items: { type: 'object' },
        description:
          'each with its form, state, language and values; a value with redacted true holds none',
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(EntriesList)
    return onFormEntries(this, flags, async (site) => {
      needEntryReads(site)
      const query = new URLSearchParams({ skip: String(flags.skip), take: String(flags.take) })
      if (args.form) query.set('form', args.form)
      for (const name of ['state', 'language', 'library', 'search', 'since', 'until'] as const)
        if (flags[name]) query.set(name, flags[name])
      if (flags.page) query.set('sentFrom', flags.page)
      if (flags.spam) query.set('includeSpam', 'true')
      const found = await site.json<{
        form?: { alias: string; name: string; key: string }
        total: number
        items: ShownEntry[]
      }>('GET', `form-entries/all/list?${query}`)
      entriesFound(
        this,
        found,
        args.form ? entryLine : (entry) => `${entryLine(entry)}  (${entry.formName})`,
      )
      return { form: found.form ?? null, total: found.total, items: found.items }
    })
  }
}
