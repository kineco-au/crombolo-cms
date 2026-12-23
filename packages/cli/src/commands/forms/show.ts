import { type AnswerCondition, INPUT_WORDS, type SiteForm } from '@crombolo/core'
import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  describeCondition,
  findForm,
  formUsage,
  siteFormOf,
  siteForms,
} from '../../support/form-edit.ts'
import { siteConfig } from '../../support/site.ts'
import { needSchemaDir } from '../../support/types.ts'

const answersShownWhen = ({ action, match, rules }: AnswerCondition): string =>
  `${action === 'hide' ? 'hidden' : 'shown'} when ${rules
    .map(({ field, operator, value }) => [field, operator, value ?? ''].join(' ').trim())
    .join(match === 'any' ? ' or ' : ' and ')}`

const KINDS = {
  form: "a form's type",
  page: 'a page type',
  block: 'a block type',
  member: 'a member type',
} as const

/** One form in full: its pages, fieldsets and fields in order, its handlers and what uses it (story 251). */
export default class FormsShow extends BaseCommand {
  static override summary =
    'one form: its type, fields and action, or its pages, fieldsets, fields and handlers, and what uses it'
  static override examples = ['<%= config.bin %> forms show contact']
  static override args = { alias: Args.string({ required: true, description: "the form's alias" }) }
  static override access = 'site' as const
  static override section = 'types' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    stdoutSchema: {},
    errors: ['not_found', 'refused'],
  } as const

  async run() {
    const { args } = await this.parse(FormsShow)
    const site = await siteConfig()
    needSchemaDir(site)
    const component = siteFormOf(siteForms(site), args.alias)
    if (component) return this.component(site, component)
    const { config, form } = await findForm(args.alias)
    const used = await formUsage(config, form)
    this.say(`Form "${form.name}" (${form.alias})`)
    const traits = [
      form.storeEntries ? 'keeps its entries' : 'keeps no entries',
      form.requiresApproval ? 'entries wait for approval' : '',
      form.stepPages ? 'one page at a time' : '',
      form.honeypot ? 'catches spam with a hidden field' : '',
      form.maxEntries ? `at most ${form.maxEntries} entries` : '',
    ].filter(Boolean)
    this.say(`  ${traits.join(' · ')}`)
    if (form.messageOnSubmit) this.say(`  after sending: "${form.messageOnSubmit}"`)
    if (form.redirectTo) this.say(`  after sending: goes to page ${form.redirectTo}`)
    form.pages.forEach((page, p) => {
      this.say(
        `\n  Page ${p + 1}${page.caption ? ` "${page.caption}"` : ''}${page.condition ? `, ${describeCondition(page.condition)}` : ''}`,
      )
      page.groups.forEach((group, g) => {
        this.say(
          `    Fieldset ${g + 1}${group.caption ? ` "${group.caption}"` : ''}${group.columns > 1 ? `, ${group.columns} columns` : ''}${group.condition ? `, ${describeCondition(group.condition)}` : ''}`,
        )
        for (const field of group.fields)
          this.say(
            `      ${field.alias.padEnd(22)} ${field.caption.padEnd(24)} ${field.type}${field.mandatory ? '  mandatory' : ''}${field.condition ? `  ${describeCondition(field.condition)}` : ''}`,
          )
        if (group.fields.length === 0) this.say('      (no fields)')
      })
    })
    this.say(form.handlers.length > 0 ? '\n  Handlers' : '\n  No handlers.')
    for (const w of form.handlers) this.say(`    ${w.name} (${w.type}), on ${w.on}`)
    if (used)
      this.say(`\n  Used by ${used.pages} page(s) and ${used.libraryForms} Library form(s).`)
    this.say('\n`crombolo forms field add <form> <alias> --type <type>` adds a field.')
    return { ...form, usedBy: used ?? null }
  }

  /** A form made by `defineForm` (story 741). */
  private async component(config: Awaited<ReturnType<typeof siteConfig>>, form: SiteForm) {
    const used = await formUsage(config, form)
    const { said: _, ...type } = form.type
    const { fields } = form
    this.say(`Form "${form.name}" (${form.alias})`)
    this.say(`  over "${type.alias}", ${KINDS[type.kind]}`)
    this.say(`  ${form.action ? `sent to the action ${form.action}` : 'keeps its entries'}`)
    if (form.values) this.say(`  takes from its page: ${form.values.join(', ')}`)
    if (type.minimumSubmitSeconds)
      this.say(`  spam when sent within ${type.minimumSubmitSeconds} second(s)`)
    if (type.maxEntries) this.say(`  at most ${type.maxEntries} entries`)
    if (type.requiresApproval) this.say('  entries wait for approval')
    this.say(`  components/${form.file}${form.markup ? '' : ', with no markup of its own'}`)
    this.say('\n  Fields')
    for (const field of fields) {
      const notes = [
        INPUT_WORDS[field.input].replace(/^an? /, ''),
        field.mandatory ? 'mandatory' : '',
        field.condition ? answersShownWhen(field.condition) : '',
      ].filter(Boolean)
      this.say(`    ${field.alias.padEnd(22)} ${field.caption.padEnd(24)} ${notes.join(', ')}`)
    }
    if (used) this.say(`\n  Used by ${used.pages} page(s); holds ${used.entries} entries.`)
    return {
      ...form,
      type,
      action: form.action ?? null,
      values: form.values ?? [],
      usedBy: used ?? null,
    }
  }
}
