/**
 * A form written as its file was until 0.109.0, for a site on 0.92 or earlier, whose forms were
 * kept in another format: `crombolo upgrade definitions` writes these, and `crombolo upgrade check --fix` then
 * converts them.
 */
import { join } from 'node:path'
import {
  type Desired,
  Entries,
  Imports,
  type SetupPlaces,
  typeName,
  definitionWriting as W,
} from '@crombolo/schema'
import {
  type FormCondition,
  HANDLER_SETTINGS,
  type SchemaForm,
  type SchemaFormField,
  type SchemaFormGroup,
  type SchemaFormHandler,
  type SchemaFormPage,
} from './form-file.ts'

const setupName = (name: string): Desired => ({ kind: 'name', name })
const values = (list: readonly string[]): Desired => W.plain([...list])
const handlersBeside = (schemaDir: string) => join(schemaDir, '..', 'handlers')

const camelCase = (key: string) => key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())

function desiredCondition(c: FormCondition | undefined): Desired | undefined {
  if (!c) return undefined
  return new Entries()
    .flag('action', c.action, 'show')
    .flag('match', c.match, 'all')
    .add('rules', {
      kind: 'list',
      items: c.rules.map((rule) =>
        new Entries()
          .set('field', rule.field)
          .set('operator', rule.operator)
          .set('value', rule.value)
          .object(),
      ),
    })
    .object()
}

const someValues = (list: readonly string[] | undefined) =>
  values(list ?? []) as Desired & { kind: 'list' }

function desiredField(f: SchemaFormField): Desired {
  // Consent is mandatory unless it says otherwise.
  const mandatoryByDefault = f.type === 'dataConsent'
  return new Entries()
    .set('key', f.key)
    .set('alias', f.alias)
    .set('type', f.type)
    .set('caption', f.caption)
    .set('helpText', f.helpText)
    .flag('mandatory', f.mandatory, mandatoryByDefault)
    .set('mandatoryMessage', f.mandatoryMessage)
    .set('pattern', f.pattern)
    .set('patternMessage', f.patternMessage)
    .flag('sensitive', f.sensitive, false)
    .set('cssClass', f.cssClass)
    .set('autocomplete', f.autocomplete)
    .some('values', someValues(f.values))
    .add('source', f.source ? W.plain({ kind: f.source.kind, parent: f.source.parent }) : undefined)
    .set('placeholder', f.placeholder)
    .set('defaultValue', f.defaultValue)
    .set('content', f.content)
    .set('maxlength', f.maxlength)
    .set('rows', f.rows)
    .set('min', f.min)
    .set('max', f.max)
    .set('step', f.step)
    .some('accept', someValues(f.accept))
    .set('maxSizeKb', f.maxSizeKb)
    .set('multiple', f.multiple)
    .add('settings', f.settings ? W.plain(f.settings) : undefined)
    .add('condition', desiredCondition(f.condition))
    .object()
}

const desiredGroupOf = (g: SchemaFormGroup): Desired =>
  new Entries()
    .set('caption', g.caption)
    .set('columns', g.columns === 1 ? undefined : g.columns)
    .add('fields', { kind: 'list', items: g.fields.map(desiredField), match: W.held })
    .add('condition', desiredCondition(g.condition))
    .object()

const desiredPage = (p: SchemaFormPage): Desired =>
  new Entries()
    .set('caption', p.caption)
    .add('groups', { kind: 'list', items: p.groups.map(desiredGroupOf), match: W.held })
    .add('condition', desiredCondition(p.condition))
    .object()

function desiredForm(form: SchemaForm, places: SetupPlaces, imports: Imports): Desired {
  const handlersDir = handlersBeside(places.schemaDir)
  /** A handler or validator named `crm.ts#tellCrm`, imported from its file. */
  const code = (ref: string) => {
    const [file = '', name = ''] = ref.split('#')
    return setupName(imports.add(name, join(handlersDir, file)))
  }
  const handler = (h: SchemaFormHandler): Desired => {
    if (h.run !== undefined)
      return new Entries()
        .set('key', h.key)
        .add('run', code(h.run))
        .set('name', h.name)
        .flag('on', h.on, 'submit')
        .object()
    // A built-in's settings are camelCase, and the type it saves as is imported.
    const builtIn = Object.hasOwn(HANDLER_SETTINGS, h.type)
    const settings = Object.entries(h.settings)
    const shaped = builtIn
      ? settings.reduce(
          (entries, [key, v]) =>
            key === 'content-type' && typeof v === 'string'
              ? entries.add('contentType', setupName(typeName(v, form.alias, places, imports)))
              : entries.set(camelCase(key), v),
          new Entries(),
        )
      : undefined
    return new Entries()
      .set('key', h.key)
      .set('type', h.type)
      .set('name', h.name)
      .flag('on', h.on, 'submit')
      .add(
        'settings',
        settings.length === 0
          ? undefined
          : shaped
            ? shaped.object()
            : W.plain(Object.fromEntries(settings)),
      )
      .object()
  }
  return (
    new Entries()
      .set('key', form.key)
      .set('name', form.name)
      .set('notes', form.notes)
      .flag('storeEntries', form.storeEntries, true)
      .flag('requiresApproval', form.requiresApproval, false)
      .set('stepPages', form.stepPages)
      .set('submitLabel', form.submitLabel)
      .set('nextLabel', form.nextLabel)
      .set('previousLabel', form.previousLabel)
      .set('messageOnSubmit', form.messageOnSubmit)
      .set('redirectTo', form.redirectTo)
      .set('theme', form.theme)
      .flag('honeypot', form.honeypot, true)
      .set('minimumSubmitSeconds', form.minimumSubmitSeconds)
      .set('maxEntries', form.maxEntries)
      .set('since', form.since)
      .add('validator', form.validator ? code(form.validator) : undefined, { getter: true })
      .add('pages', { kind: 'list', items: form.pages.map(desiredPage), match: W.held })
      // A getter, so the form's type does not follow its handlers' (story 503).
      .some(
        'handlers',
        { kind: 'list', items: form.handlers.map(handler), match: W.held } as Desired & {
          kind: 'list'
        },
        { getter: true },
      )
      .object()
  )
}

/** A form's file, new. */
export function formFileText(file: string, form: SchemaForm, places: SetupPlaces): string {
  const imports = new Imports('form')
  const desired = desiredForm(form, places, imports)
  return `${W.importLines(file, imports.wanted).join('\n')}\n\nexport const ${form.alias} = form(${W.print(desired, '', 0, true)})\n`
}
