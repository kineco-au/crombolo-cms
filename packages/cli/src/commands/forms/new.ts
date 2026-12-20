import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  DefinitionWriteError,
  FORM_EXTENSION,
  FORMS_DIR,
  isExportName,
  newForm,
  setupPlacesOf,
  setupText,
} from '@crombolo/schema'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { describeDefinition, describeSync, here } from '../../support/describe.ts'
import { heldIn } from '../../support/in-workspace.ts'
import { kindFlags, placeForFiles } from '../../support/kinds.ts'
import { siteConfig } from '../../support/site.ts'
import { applySchema, loadTypes, needSchemaDir, refuseOwnProblems } from '../../support/types.ts'

export default class FormsNew extends BaseCommand {
  static override summary = 'write a form asking for a name and an email address, then apply it'
  static override examples = ['<%= config.bin %> forms new contact --name "Get in touch"']
  static override args = {
    alias: Args.string({ required: true, description: "the form's alias" }),
  }
  static override flags = {
    name: Flags.string({ summary: "the form's name", helpValue: '<name>' }),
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
}
