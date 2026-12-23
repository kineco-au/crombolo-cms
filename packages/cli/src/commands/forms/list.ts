import { allFormFields } from '@crombolo/core'
import { BaseCommand } from '../../base.ts'
import { formUsage, siteForms } from '../../support/form-edit.ts'
import { siteConfig } from '../../support/site.ts'
import { loadTypes, needSchemaDir } from '../../support/types.ts'

/** The site's forms (story 251). */
export default class FormsList extends BaseCommand {
  static override summary = "the site's forms"
  static override description =
    'Each with its name, fields and handlers, or, for a form that is a component, its type, fields and action; with how many pages and Library forms use it, and how many entries it holds, when the site has a database. `crombolo forms show <alias>` shows one.'
  static override examples = ['<%= config.bin %> forms list']
  static override access = 'site' as const
  static override section = 'types' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      {
        name: 'items',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'alias', type: 'string' },
            { name: 'name', type: 'string' },
            { name: 'fields', type: 'integer' },
            { name: 'handlers', type: 'integer' },
            {
              name: 'type',
              type: 'string',
              nullable: true,
              description:
                "the alias of its type; null for a form in a file of the forms designer's",
            },
            { name: 'asks', type: 'array', items: { type: 'string' } },
            {
              name: 'action',
              type: 'string',
              nullable: true,
              description: 'the action it is sent to; null for one that keeps its entries',
            },
            { name: 'pages', type: 'integer', nullable: true },
            { name: 'libraryForms', type: 'integer', nullable: true },
            { name: 'entries', type: 'integer', nullable: true },
          ],
        },
      },
      {
        name: 'problems',
        type: 'array',
        items: { type: 'object' },
        description: 'each form that cannot be read, with its file, its line and why',
      },
    ],
    errors: ['not_found'],
  } as const

  async run() {
    const config = await siteConfig()
    needSchemaDir(config)
    const forms = [...(loadTypes(config).set.forms ?? [])].sort((a, b) =>
      a.alias.localeCompare(b.alias),
    )
    const said = siteForms(config)
    const items: Array<{
      alias: string
      name: string
      fields: number
      handlers: number
      type: string | null
      asks: string[]
      action: string | null
      pages: number | null
      libraryForms: number | null
      entries: number | null
    }> = []
    for (const form of forms) {
      const used = await formUsage(config, form)
      items.push({
        alias: form.alias,
        name: form.name,
        fields: allFormFields(form).length,
        handlers: form.handlers.length,
        type: null,
        asks: allFormFields(form).map((field) => field.alias),
        action: null,
        pages: used?.pages ?? null,
        libraryForms: used?.libraryForms ?? null,
        entries: used?.entries ?? null,
      })
    }
    for (const form of said.forms) {
      const used = await formUsage(config, form)
      items.push({
        alias: form.alias,
        name: form.name,
        fields: form.fields.length,
        handlers: 0,
        type: form.type.alias,
        asks: form.fields.map((field) => field.alias),
        action: form.action ?? null,
        pages: used?.pages ?? null,
        libraryForms: used?.libraryForms ?? null,
        entries: used?.entries ?? null,
      })
    }
    items.sort((a, b) => a.alias.localeCompare(b.alias))
    const does = (item: (typeof items)[number]) =>
      item.type === null
        ? `${item.fields} field(s), ${item.handlers} handler(s)`
        : `over ${item.type}, asks ${item.asks.join(', ')}; ${item.action ? `sent to ${item.action}` : 'keeps its entries'}`
    for (const item of items)
      this.say(
        `  ${item.alias.padEnd(24)} ${item.name.padEnd(28)} ${does(item)}${item.pages === null ? '' : `, used by ${item.pages} page(s) and ${item.libraryForms} Library form(s), ${item.entries} entries`}`,
      )
    if (items.length === 0)
      this.say('The site has no forms: `crombolo forms new <alias>` makes one.')
    for (const { file, line, message } of said.problems)
      this.say(`  [error]  components/${file}:${line}: ${message}`)
    return {
      items,
      problems: said.problems.map((one) => ({ ...one, file: `components/${one.file}` })),
    }
  }
}
