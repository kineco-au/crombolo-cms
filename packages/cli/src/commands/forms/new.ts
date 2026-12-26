import { join } from 'node:path'
import { nameFor } from '@crombolo/schema'
import {
  componentSources,
  type FormsPlace,
  type NewFormType,
  newFormChoices,
  newSiteForm,
} from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { here } from '../../support/describe.ts'
import { withFilesWhere } from '../../support/forms.ts'
import { kindFlags, writeFileWhere } from '../../support/kinds.ts'
import { choose, chooseSome, interactive } from '../../support/prompt.ts'
import { siteConfig } from '../../support/site.ts'
import { loadTypes, needSchemaDir } from '../../support/types.ts'

export default class FormsNew extends BaseCommand {
  static override summary = 'write a form over a type, sent to an action'
  static override description =
    'The form is a component, components/forms/<alias>.tsx, drawing each field of its type in order, as New form in the back office writes it. Without --type it asks for one, with the fields and the action, and off a terminal it is refused. Over a member or page type name each field it asks with --field; a member type has name, email, username and password besides its own. An action written for another type is refused, and without --action it keeps its entries. `crombolo types new <alias> --kind form` makes a type for one.'
  static override examples = [
    '<%= config.bin %> forms new tableBookings --type tableBooking --action bookings.book',
    '<%= config.bin %> forms new signUp --type member --field name --field email --field password',
  ]
  static override args = {
    alias: Args.string({ required: true, description: "the form's alias" }),
  }
  static override flags = {
    name: Flags.string({ summary: "the form's name", helpValue: '<name>' }),
    type: Flags.string({ summary: 'the type it is over', helpValue: '<type>' }),
    field: Flags.string({
      summary: 'over a type editors also use: a field it asks; give each',
      helpValue: '<field>',
      multiple: true,
      dependsOn: ['type'],
    }),
    action: Flags.string({
      summary: 'the action it is sent to',
      helpValue: '<module.name>',
      dependsOn: ['type'],
    }),
    folder: Flags.string({
      summary: 'the folder of components/forms/ it goes in',
      helpValue: '<folder>',
    }),
    ...kindFlags,
  }
  static override access = 'site' as const
  static override section = 'code' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'created', type: 'array', items: { type: 'string' } },
      { name: 'schema', type: 'string' },
    ],
    errors: ['usage', 'not_found', 'conflict', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(FormsNew)
    const config = await siteConfig()
    needSchemaDir(config)
    const made = await withFilesWhere(config, flags.workspace, async (own) => {
      const place: FormsPlace = {
        loaded: loadTypes(own),
        componentsDir: own.componentsDir,
        files: componentSources(own.componentsDir),
      }
      const asked =
        flags.type === undefined
          ? await askWhich(place)
          : { type: flags.type, fields: flags.field, action: flags.action }
      return newSiteForm(place, {
        alias: args.alias,
        name: flags.name ?? sentence(nameFor(args.alias)),
        folder: flags.folder,
        ...asked,
      })
    })
    if (!made.ok)
      this.fail(
        ({ invalid: 'refused', notFound: 'not_found', conflict: 'conflict' } as const)[made.status],
        made.message,
      )
    const file = join(config.componentsDir, ...made.path.split('/'))
    const workspace = await writeFileWhere(this, config, file, made.content, flags)
    this.say(`  created  ${here(file)}`)
    return {
      created: [here(file)],
      schema: workspace ? `in the workspace "${workspace.name}"` : 'no change',
    }
  }
}

/** Asks what *New form* does: the type, its fields where editors use it too, and the action. */
async function askWhich(
  place: FormsPlace,
): Promise<{ type: string; fields?: string[]; action?: string }> {
  const { types, actions } = newFormChoices(place)
  const names = types.map(({ alias }) => alias).join(', ')
  if (types.length === 0)
    throw new CliError('refused', 'There is no type a form may be over.', {
      hint: '`crombolo types new <alias> --kind form` makes one.',
    })
  if (!interactive())
    throw new CliError('usage', 'Name the type the form is over.', {
      hint: `Pass --type with one of ${names}.`,
    })
  const type: NewFormType = await choose('Type', types, ({ name }) => name)
  const fields =
    type.kind === 'form'
      ? undefined
      : (await chooseSome('Fields', type.fields, ({ name }) => name)).map(({ alias }) => alias)
  const action = await choose(
    'Action',
    [undefined, ...actions.filter((one) => one.type === null || one.type === type.alias)],
    (one) => one?.id ?? 'Keep the entries',
  )
  return {
    type: type.alias,
    ...(fields ? { fields } : {}),
    ...(action ? { action: action.id } : {}),
  }
}

/** `Table Bookings` → `Table bookings`. */
const sentence = (name: string) => name.replace(/(?<=\s)[A-Z](?=[a-z])/g, (c) => c.toLowerCase())
