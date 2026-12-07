/**
 * A form definition → the canonical text the schema's hash is taken over, as
 * `canonical.ts` is for types: it must not change.
 */
import type {
  FormCondition,
  SchemaForm,
  SchemaFormField,
  SchemaFormGroup,
  SchemaFormHandler,
  SchemaFormPage,
} from '@crombolo/core'

function str(value: string): string {
  return JSON.stringify(value)
}

function scalar(value: unknown): string {
  if (typeof value === 'string') return str(value)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return `[${value.map(scalar).join(', ')}]`
  if (value === null || value === undefined) return '""'
  // A table, such as a send-to-URL handler's headers, as an inline table.
  const entries = Object.entries(value as Record<string, unknown>)
  return `{ ${entries.map(([key, inner]) => `${keyOf(key)} = ${scalar(inner)}`).join(', ')} }`
}

/** Handler settings arrive from the API, so a key may need quoting. */
function keyOf(key: string): string {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : str(key)
}

function line(out: string[], key: string, value: unknown, when = true): void {
  if (!when || value === undefined) return
  out.push(`${keyOf(key)} = ${scalar(value)}`)
}

/** The rules on one line, as an array of inline tables. */
function writeCondition(out: string[], header: string, condition: FormCondition): void {
  out.push('', `[${header}]`)
  line(out, 'action', condition.action)
  line(out, 'match', condition.match)
  const rules = condition.rules.map((rule) => {
    const parts = [`field = ${str(rule.field)}`, `operator = ${str(rule.operator)}`]
    if (rule.value !== undefined) parts.push(`value = ${str(rule.value)}`)
    return `{ ${parts.join(', ')} }`
  })
  out.push(`rule = [${rules.join(', ')}]`)
}

function writeField(out: string[], header: string, field: SchemaFormField): void {
  out.push('', `[[${header}]]`)
  line(out, 'key', field.key)
  line(out, 'alias', field.alias)
  line(out, 'type', field.type)
  line(out, 'caption', field.caption)
  line(out, 'help-text', field.helpText)
  // Consent defaults to mandatory, so the key is written only when it differs
  // from what the parser would infer — otherwise a round trip would add it.
  const mandatoryByDefault = field.type === 'dataConsent'
  line(out, 'mandatory', field.mandatory, field.mandatory !== mandatoryByDefault)
  line(out, 'mandatory-message', field.mandatoryMessage)
  line(out, 'pattern', field.pattern)
  line(out, 'pattern-message', field.patternMessage)
  line(out, 'sensitive', true, field.sensitive)
  line(out, 'css-class', field.cssClass)
  line(out, 'autocomplete', field.autocomplete)
  line(out, 'values', field.values, field.values.length > 0)
  if (field.source)
    out.push(`source = { kind = ${str(field.source.kind)}, parent = ${str(field.source.parent)} }`)
  line(out, 'placeholder', field.placeholder)
  line(out, 'default-value', field.defaultValue)
  line(out, 'content', field.content)
  line(out, 'maxlength', field.maxlength)
  line(out, 'rows', field.rows)
  line(out, 'min', field.min)
  line(out, 'max', field.max)
  line(out, 'step', field.step)
  line(out, 'accept', field.accept, field.accept.length > 0)
  line(out, 'max-size-kb', field.maxSizeKb)
  line(out, 'multiple', field.multiple)
  const settings = Object.keys(field.settings ?? {}).sort()
  // Inline, so a bundle type's settings stay inside the one field they belong to.
  if (field.settings)
    out.push(
      `settings = { ${settings.map((key) => `${keyOf(key)} = ${scalar(field.settings?.[key])}`).join(', ')} }`,
    )
  if (field.condition) writeCondition(out, `${header}.condition`, field.condition)
}

function writeGroup(out: string[], header: string, group: SchemaFormGroup): void {
  out.push('', `[[${header}]]`)
  line(out, 'caption', group.caption)
  line(out, 'columns', group.columns, group.columns !== 1)
  if (group.condition) writeCondition(out, `${header}.condition`, group.condition)
  for (const field of group.fields) writeField(out, `${header}.field`, field)
}

function writePage(out: string[], page: SchemaFormPage): void {
  out.push('', '[[page]]')
  line(out, 'caption', page.caption)
  if (page.condition) writeCondition(out, 'page.condition', page.condition)
  for (const group of page.groups) writeGroup(out, 'page.group', group)
}

/** 0.92 wrote a form's handlers as `[[workflow]]`, which its hash took in (story 539). */
type HandlerBlock = 'handler' | 'workflow'

function writeHandler(out: string[], handler: SchemaFormHandler, block: HandlerBlock): void {
  out.push('', `[[${block}]]`)
  line(out, 'key', handler.key)
  line(out, 'run', handler.run)
  line(out, 'type', handler.type, handler.run === undefined)
  line(out, 'name', handler.name)
  line(out, 'on', handler.on, handler.on !== 'submit')
  const keys = Object.keys(handler.settings).sort()
  if (keys.length > 0) {
    out.push('', `[${block}.settings]`)
    for (const key of keys) line(out, key, handler.settings[key])
  }
}

export function canonicalForm(form: SchemaForm, block: HandlerBlock = 'handler'): string {
  const out: string[] = ['[form]']
  line(out, 'key', form.key)
  line(out, 'alias', form.alias)
  line(out, 'name', form.name)
  line(out, 'notes', form.notes)
  line(out, 'store-entries', false, !form.storeEntries)
  line(out, 'requires-approval', true, form.requiresApproval)
  line(out, 'step-pages', true, form.stepPages === true)
  line(out, 'submit-label', form.submitLabel)
  line(out, 'next-label', form.nextLabel)
  line(out, 'previous-label', form.previousLabel)
  line(out, 'message-on-submit', form.messageOnSubmit)
  line(out, 'redirect-to', form.redirectTo)
  line(out, 'theme', form.theme)
  line(out, 'honeypot', false, !form.honeypot)
  line(out, 'minimum-submit-seconds', form.minimumSubmitSeconds)
  line(out, 'max-entries', form.maxEntries)
  line(out, 'since', form.since)
  line(out, 'validator', form.validator)
  for (const page of form.pages) writePage(out, page)
  for (const handler of form.handlers) writeHandler(out, handler, block)
  return `${out.join('\n')}\n`
}
