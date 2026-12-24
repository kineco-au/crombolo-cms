import { entryFormKey } from '@crombolo/server'
import { BaseCommand } from '../../base.ts'
import { formUsage, siteForms } from '../../support/forms.ts'
import { siteConfig } from '../../support/site.ts'
import { needSchemaDir } from '../../support/types.ts'

/** The site's forms (story 251). */
export default class FormsList extends BaseCommand {
  static override summary = "the site's forms"
  static override description =
    'Each with its name, its type, fields and action; with how many pages and Library elements show it, and how many entries it holds, when the site has a database. `crombolo forms show <alias>` shows one.'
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
            {
              name: 'key',
              type: 'string',
              description:
                'what its entries are kept under and a page that shows it stores: its own key, or its alias',
            },
            { name: 'name', type: 'string' },
            { name: 'type', type: 'string', description: 'the alias of its type' },
            { name: 'asks', type: 'array', items: { type: 'string' } },
            {
              name: 'action',
              type: 'string',
              nullable: true,
              description: 'the action it is sent to; null for one that keeps its entries',
            },
            { name: 'pages', type: 'integer', nullable: true },
            {
              name: 'elements',
              type: 'integer',
              nullable: true,
              description: "the Library's elements that show it",
            },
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
    const said = siteForms(config)
    const items = []
    for (const form of [...said.forms].sort((a, b) => a.alias.localeCompare(b.alias))) {
      const used = await formUsage(config, form)
      items.push({
        alias: form.alias,
        key: entryFormKey(form),
        name: form.name,
        type: form.type.alias,
        asks: form.fields.map((field) => field.alias),
        action: form.action ?? null,
        pages: used?.pages ?? null,
        elements: used?.elements ?? null,
        entries: used?.entries ?? null,
      })
    }
    for (const item of items)
      this.say(
        `  ${item.alias.padEnd(24)} ${item.name.padEnd(28)} over ${item.type}, asks ${item.asks.join(', ')}; ${item.action ? `sent to ${item.action}` : 'keeps its entries'}${item.pages === null ? '' : `, used by ${item.pages} page(s) and ${item.elements} Library element(s), ${item.entries} entries`}`,
      )
    if (items.length === 0)
      this.say('The site has no forms: `crombolo forms new <alias> --type <type>` makes one.')
    for (const { file, line, message } of said.problems)
      this.say(`  [error]  components/${file}:${line}: ${message}`)
    return {
      items,
      problems: said.problems.map((one) => ({ ...one, file: `components/${one.file}` })),
    }
  }
}
