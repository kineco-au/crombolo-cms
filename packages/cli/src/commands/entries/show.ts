import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { needEntryReads, onFormEntries, type ShownEntry } from '../../support/form-entries.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

const KINDS = { page: 'page', library: 'Library form' } as const

/** One entry in full (story 744). */
export default class EntriesShow extends BaseCommand {
  static override summary = "one entry in full, in its form's words"
  static override description =
    'A sensitive answer is withheld without the permission to see it, and so is one nothing is known of, as where its form is gone.'
  static override examples = ['<%= config.bin %> entries show 2c9f…']
  static override args = {
    id: Args.string({
      required: true,
      description: "the entry's id, from `crombolo entries list`",
    }),
  }
  static override flags = { ...profileFlags }
  static override access = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [
      whereField,
      {
        name: 'entry',
        type: 'object',
        description:
          'its id, form, state, language, the page it was sent from, and values, each with its label',
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(EntriesShow)
    return onFormEntries(this, flags, async (site) => {
      needEntryReads(site)
      const entry = await site.json<ShownEntry>(
        'GET',
        `form-entries/entry/${encodeURIComponent(args.id)}`,
      )
      this.say(
        `  ${entry.formName}  ${entry.state}${entry.spam ? ' (spam)' : ''}  ${[
          entry.createDate.slice(0, 16).replace('T', ' '),
          entry.culture,
          entry.sentFrom &&
            `from ${entry.sentFrom.name ?? `a deleted ${KINDS[entry.sentFrom.kind]}`}`,
        ]
          .filter(Boolean)
          .join(', ')}`,
      )
      for (const value of entry.values)
        this.say(
          `  ${value.label ?? value.fieldAlias}: ${
            value.redacted
              ? '(withheld)'
              : (value.labels ?? value.values).join('; ') || '(not answered)'
          }`,
        )
      return { entry }
    })
  }
}
