import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { saidOnce } from '@crombolo/core'
import { contentTypeFor } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError, type ErrorKind } from '../../errors.ts'
import { many } from '../../support/flags.ts'
import { onFormEntries } from '../../support/form-entries.ts'
import { profileFlags } from '../../support/remote.ts'
import { whereField } from '../../support/site-flags.ts'

/** The capability a site offers adding an entry under. */
const FORM_ENTRY_ADD = 'form-entry-add'

interface Added {
  entry: {
    id: string
    form: { key: string; alias: string }
    state: string
    culture: string | null
    values: Record<string, unknown>
  }
  ignored: string[]
}

const KINDS: Record<number, ErrorKind> = {
  400: 'usage',
  401: 'auth',
  404: 'not_found',
  503: 'unavailable',
}

/** Adds an entry (story 743). */
export default class EntriesAdd extends BaseCommand {
  static override summary = "add an entry of a form's type"
  static override description =
    "Each field is converted and checked by the type as when a visitor sends it, and one that is wrong is named. Give a field again for each of several choices. A type that is not a form's needs --fields, the ones to keep, and --name, what its entries are listed under."
  static override examples = [
    '<%= config.bin %> entries add callbackRequest name=Ada phone="020 7946 0000"',
    '<%= config.bin %> entries add jobApplication name=Ada --file cv=./ada.pdf',
    '<%= config.bin %> entries add subscriber email=ada@example.com --fields email --name "Trade sign-up"',
  ]
  static override strict = false
  static override args = {
    type: Args.string({
      required: true,
      description: 'the type, by its alias, then its fields as field=value',
    }),
  }
  static override flags = {
    ...profileFlags,
    file: many('a file for an upload field, as field=path; repeatable', '<field>=<path>'),
    fields: Flags.string({
      summary: "the fields to keep, of a type that is not a form's",
      helpValue: '<field,…>',
    }),
    name: Flags.string({
      summary: "what its entries are listed under, in place of the type's name",
      helpValue: '<name>',
    }),
    language: Flags.string({ summary: 'the language it was filled in', helpValue: '<iso>' }),
  }
  static override access = 'site' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      whereField,
      {
        name: 'entry',
        type: 'object',
        description: 'its id, form (key and alias), state, culture and values',
      },
      {
        name: 'ignored',
        type: 'array',
        items: { type: 'string' },
        description: 'the fields given that an entry of the type does not keep',
      },
    ],
    errors: ['usage', 'auth', 'not_found', 'refused', 'io', 'unavailable'],
  } as const

  async run() {
    const { args, argv, flags } = await this.parse(EntriesAdd)
    const pair = (text: string, what: string): [string, string] => {
      const at = text.indexOf('=')
      if (at < 1) throw new CliError('usage', `"${text}" is not ${what}.`)
      return [text.slice(0, at), text.slice(at + 1)]
    }
    const answers = [
      ...(argv as string[]).slice(1).map((text) => pair(text, 'field=value')),
      ...flags.file.map((text) => {
        const [field, path] = pair(text, 'field=path')
        return [field, fileAt(path)] as const
      }),
    ]
    const fields = flags.fields
      ?.split(',')
      .map((field) => field.trim())
      .filter(Boolean)
    // The site's own route audits it.
    this.auditedElsewhere = true
    return onFormEntries(this, flags, async (site) => {
      if (!site.offers(FORM_ENTRY_ADD))
        throw new CliError(
          'refused',
          'This site needs a newer crombolo to add an entry from the command line.',
          { hint: `${site.site} has to be upgraded first.` },
        )
      const response = await site.call('POST', 'form-entries/add', {
        type: args.type,
        answers,
        ...(fields ? { fields } : {}),
        ...(flags.name !== undefined ? { name: flags.name } : {}),
        ...(flags.language ? { language: flags.language } : {}),
      })
      if (!response.ok) throw await refusal(response)
      const added = (await response.json()) as Added
      this.say(`  ${added.entry.id}  ${added.entry.form.alias}  ${added.entry.state}`)
      if (added.ignored.length > 0) this.say(`  left out: ${added.ignored.join(', ')}`)
      return added
    })
  }
}

function fileAt(path: string) {
  try {
    const name = basename(path)
    return { name, type: contentTypeFor(name), data: readFileSync(path).toString('base64') }
  } catch (error) {
    throw new CliError('io', `${path} could not be read: ${(error as Error).message}`)
  }
}

async function refusal(response: Response): Promise<CliError> {
  const { title, detail, errors } = (await response.json().catch(() => ({}))) as {
    title?: string
    detail?: string
    errors?: Array<{ field: string; message: string }>
  }
  const said = saidOnce(title ?? `The site answered ${response.status}.`, detail)
  const wrong = errors?.map(({ field, message }) => `\n  ${field}: ${message}`).join('') ?? ''
  return new CliError(KINDS[response.status] ?? 'refused', `${said}${wrong}`, {
    ...(errors ? { details: { errors } } : {}),
  })
}
