import { join } from 'node:path'
import { componentSources, formUsers } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { formOf, formUsage, withFilesWhere } from '../../support/forms.ts'
import { kindFlags } from '../../support/kinds.ts'
import { siteConfig } from '../../support/site.ts'
import { commitFileEdits, localOnly } from '../../support/type-edit.ts'
import { needSchemaDir, serversField } from '../../support/types.ts'

/** A form removed (story 251); refused while anything shows it. */
export default class FormsRemove extends BaseCommand {
  static override summary = 'remove a form nothing shows'
  static override description =
    'Refused while a page or a Library element picks it, or a component draws it, saying which. Its entries are kept.'
  static override examples = ['<%= config.bin %> forms remove oldSurvey']
  static override args = { alias: Args.string({ required: true, description: "the form's alias" }) }
  static override flags = {
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
    'no-apply': Flags.boolean({
      summary: 'change it, and leave applying it to `crombolo types sync`',
    }),
    ...kindFlags,
  }
  static override access = 'site' as const
  static override section = 'code' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'type', type: 'string' },
      { name: 'changed', type: 'boolean' },
      { name: 'applied', type: 'boolean' },
      { name: 'findings', type: 'array', items: { type: 'string' } },
      { name: 'schema', type: 'string', nullable: true },
      serversField,
    ],
    errors: ['not_found', 'usage', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(FormsRemove)
    const config = await siteConfig()
    needSchemaDir(config)
    const {
      form,
      pages = 0,
      elements = 0,
      drawn,
    } = await withFilesWhere(config, flags.workspace, async (own, workspace) => {
      const form = formOf(own, args.alias)
      return {
        form,
        ...(await formUsage(config, form, workspace)),
        drawn: formUsers(componentSources(own.componentsDir), form.file),
      }
    })
    if (pages + elements + drawn.length > 0)
      throw new CliError('refused', `"${form.name}" is in use, so it was not removed.`, {
        details: [
          ...(pages > 0 ? [`${pages} page(s) pick it`] : []),
          ...(elements > 0 ? [`${elements} Library element(s) show it`] : []),
          ...drawn.map((path) => `components/${path} draws it`),
        ],
        hint: 'Take it out of those first.',
      })
    return commitFileEdits(
      this,
      {
        config,
        alias: form.alias,
        edits: [{ file: join(config.componentsDir, ...form.file.split('/')), next: null }],
      },
      [`The form "${form.name}" (${form.alias}) is removed; its entries are kept.`],
      localOnly(flags),
    )
  }
}
