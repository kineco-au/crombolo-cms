/**
 * What *New form* and `crombolo forms new --type` write (story 747): one file, a form over a
 * type and an action, each field drawn whole in the type's order. `docs/forms.md`, "New form".
 */
import { posix } from 'node:path'
import { definitionWriting } from './definition-write.ts'
import { tagOf } from './site-forms.ts'
import { FORMS_DIR } from './type-kind.ts'

const { keyText, quoted } = definitionWriting
const WIDTH = 100

export interface NewSiteForm {
  /** Its file's name, `tableBookings`. */
  alias: string
  /** The folder of `components/forms/` it goes in, `''` for the top. */
  folder?: string
  name: string
  type: {
    alias: string
    /** Its file, by its path from `components/`: `content-types/tableBooking.type.ts`. */
    file: string
  }
  /** What it asks, in order. */
  asks: readonly string[]
  /** Whether it says what it asks itself, over a type editors also use. */
  names: boolean
  /** The action it is sent to: what its module exports it as, and the module from `components/`. */
  action?: { name: string; file: string }
}

/** A form's file, by its path under `components/`. */
export const siteFormPath = ({ alias, folder }: Pick<NewSiteForm, 'alias' | 'folder'>): string =>
  posix.join(FORMS_DIR, folder ?? '', `${alias}.tsx`)

interface Import {
  what: string
  from: string
}

const importLine = ({ what, from }: Import) => `import ${what} from ${quoted(from)}\n`

/** The formatter's order: the furthest folder first, then by name. */
const further = (a: Import, b: Import) => (a.from < b.from ? -1 : 1)

/** The text of a new form's file, as the formatter leaves it. */
export function siteFormText(form: NewSiteForm): string {
  const component = tagOf(form.alias)
  const taken = new Set([component, 'defineForm'])
  /** The name something imported goes by here: its own, unless that is taken. */
  const local = (name: string, otherwise: string) => {
    const given = taken.has(name) ? `${name}${otherwise}` : name
    taken.add(given)
    return given
  }
  const at = posix.dirname(siteFormPath(form))
  const specifier = (file: string) => {
    const path = posix.relative(at, file)
    return path.startsWith('.') ? path : `./${path}`
  }
  const named = (name: string, as: string) => (name === as ? `{ ${name} }` : `{ ${name} as ${as} }`)

  const type = local(form.type.alias, 'Type')
  const imports: Import[] = [
    { what: named(form.type.alias, type), from: specifier(form.type.file) },
  ]
  let action: string | undefined
  if (form.action) {
    const whole = form.action.name === 'default'
    action = local(whole ? 'action' : form.action.name, 'Action')
    imports.push({
      what: whole ? action : named(form.action.name, action),
      from: specifier(form.action.file),
    })
  }

  const says = [
    `name: ${quoted(form.name)}`,
    `type: ${type}`,
    ...(form.names ? [`fields: [${form.asks.map(quoted).join(', ')}]`] : []),
    ...(action ? [`action: ${action}`] : []),
  ]
  const flat = `{ ${says.join(', ')} }`
  const markup = '({ fields, submit, sent }) =>'
  const opening = `export const ${component} = defineForm(`
  const onOneLine = `${opening}${flat}, ${markup}`.length <= WIDTH
  const inside = onOneLine ? '  ' : '    '
  const drawn = (alias: string) =>
    keyText(alias) === alias ? `{fields.${alias}}` : `{fields[${quoted(alias)}]}`
  const body = [
    'sent ? (',
    '  <p>Thank you.</p>',
    ') : (',
    '  <>',
    ...form.asks.map((alias) => `    ${drawn(alias)}`),
    "    {submit('Send')}",
    '  </>',
    '),',
  ]
    .map((line) => `${inside}${line}\n`)
    .join('')
  const listed = (entry: string) =>
    entry.length + 5 <= WIDTH || !form.names || !entry.startsWith('fields: ')
      ? `    ${entry},\n`
      : `    fields: [\n${form.asks.map((alias) => `      ${quoted(alias)},\n`).join('')}    ],\n`
  const said = flat.length + 3 <= WIDTH ? `  ${flat},\n` : `  {\n${says.map(listed).join('')}  },\n`
  return `import { defineForm } from '@crombolo/crombolo'
${imports.sort(further).map(importLine).join('')}
${onOneLine ? `${opening}${flat}, ${markup}\n` : `${opening}\n${said}  ${markup}\n`}${body})
`
}
