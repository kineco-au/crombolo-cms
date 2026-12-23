import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  DefinitionWriteError,
  FORM_EXTENSION,
  FORMS_DIR,
  isExportName,
  nameFor,
  newForm,
  setupPlacesOf,
  setupText,
} from '@crombolo/schema'
import { componentSources, newSiteForm } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { describeDefinition, describeSync, here } from '../../support/describe.ts'
import { heldIn } from '../../support/in-workspace.ts'
import { type KindFlags, kindFlags, placeForFiles, writeFileWhere } from '../../support/kinds.ts'
import { siteConfig } from '../../support/site.ts'
import { applySchema, loadTypes, needSchemaDir, refuseOwnProblems } from '../../support/types.ts'

export default class FormsNew extends BaseCommand {
  static override summary = 'write a form over a type, sent to an action'
  static override description = [
    'With --type, the form is a component, components/forms/<alias>.tsx, drawing each field of its type in order, as New form in the back office writes it. Over a member or page type name each field it asks with --field; a member type has name, email, username and password besides its own. An action written for another type is refused, and without --action it keeps its entries.',
    "Without --type, it writes a form in a file of the forms designer's, asking for a name and an email address, then applies it.",
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> forms new tableBookings --type tableBooking --action bookings.book',
    '<%= config.bin %> forms new signUp --type member --field name --field email --field password',
    '<%= config.bin %> forms new contact --name "Get in touch"',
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
      dependsOn: ['type'],
    }),
    ...kindFlags,
  }
  static override access = 'site' as const
  static override section = 'types' as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'created', type: 'array', items: { type: 'string' } },
      { name: 'schema', type: 'string' },
    ],
    errors: ['not_found', 'conflict', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(FormsNew)
    const config = await siteConfig()
    needSchemaDir(config)
    const loaded = loadTypes(config)
    if (flags.type !== undefined)
      return this.component(config, loaded, { ...args, ...flags, type: flags.type })
    if ((loaded.set.forms ?? []).some((f) => f.alias === args.alias))
      this.fail('conflict', `There is already a form with the alias "${args.alias}".`)
    const form = newForm(args.alias, flags.name)
    refuseOwnProblems(
      { ...loaded.set, forms: [...(loaded.set.forms ?? []), form] },
      `components/forms/${args.alias}`,
      config.schemaDir,
    )
    if (!isExportName(args.alias))
      this.fail(
        'refused',
        `"${args.alias}" cannot name a form: use letters and digits, as in contactUs.`,
      )
    const places = setupPlacesOf(loaded)
    const file = join(config.componentsDir, FORMS_DIR, `${args.alias}${FORM_EXTENSION}`)
    let text = ''
    try {
      text = setupText(file, undefined, { kind: 'form', form }, places)
    } catch (error) {
      if (error instanceof DefinitionWriteError) this.fail('refused', error.message)
      throw error
    }
    // Story 684: a workflow naming types and code holds a new form in Main.
    const place = await placeForFiles(config, [{ file, next: text }], flags)
    this.say(
      `  added    ${describeDefinition({ kind: 'form', alias: args.alias, name: form.name })}`,
    )
    if ('workspace' in place) {
      this.say(heldIn(place.workspace))
      return { created: [here(file)], schema: `in the workspace "${place.workspace.name}"` }
    }
    await mkdir(join(file, '..'), { recursive: true })
    await writeFile(file, text)
    const report = await applySchema(this, config)
    await place.after?.()
    return { created: [here(file)], schema: describeSync(report) }
  }
  /** A form that is a component (story 747), as *New form* writes it. */
  private async component(
    config: Awaited<ReturnType<typeof siteConfig>>,
    loaded: ReturnType<typeof loadTypes>,
    asked: {
      alias: string
      name?: string
      type: string
      field?: string[]
      action?: string
      folder?: string
    } & KindFlags,
  ) {
    const made = newSiteForm(
      {
        loaded,
        componentsDir: config.componentsDir,
        files: componentSources(config.componentsDir),
      },
      {
        alias: asked.alias,
        name: asked.name ?? sentence(nameFor(asked.alias)),
        type: asked.type,
        fields: asked.field,
        action: asked.action,
        folder: asked.folder,
      },
    )
    if (!made.ok)
      this.fail(
        ({ invalid: 'refused', notFound: 'not_found', conflict: 'conflict' } as const)[made.status],
        made.message,
      )
    const file = join(config.componentsDir, ...made.path.split('/'))
    const workspace = await writeFileWhere(this, config, file, made.content, asked)
    this.say(`  created  ${here(file)}`)
    return {
      created: [here(file)],
      schema: workspace ? `in the workspace "${workspace.name}"` : 'no change',
    }
  }
}

/** `Table Bookings` → `Table bookings`. */
const sentence = (name: string) => name.replace(/(?<=\s)[A-Z](?=[a-z])/g, (c) => c.toLowerCase())
