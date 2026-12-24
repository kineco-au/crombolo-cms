import { type AnswerCondition, INPUT_WORDS } from '@crombolo/core'
import { entryFormKey } from '@crombolo/server'
import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { formOf, formUsage } from '../../support/forms.ts'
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

/** One form in full (story 251). */
export default class FormsShow extends BaseCommand {
  static override summary = 'one form: its type, fields and action, and what uses it'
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
    const config = await siteConfig()
    needSchemaDir(config)
    const form = formOf(config, args.alias)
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
    if (used)
      this.say(
        `\n  Used by ${used.pages} page(s) and ${used.elements} Library element(s); holds ${used.entries} entries.`,
      )
    return {
      ...form,
      key: entryFormKey(form),
      type,
      action: form.action ?? null,
      values: form.values ?? [],
      usedBy: used ?? null,
    }
  }
}
