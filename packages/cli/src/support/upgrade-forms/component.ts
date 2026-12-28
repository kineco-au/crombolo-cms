/**
 * A form's own component as the markup of the form it becomes (story 751): its code as it is,
 * with the button, and each field the form no longer draws as it was, written out in place. One
 * that cannot follow is left.
 */
import { quotedPath } from '@crombolo/core'
import type { SiteFormMarkup } from '@crombolo/schema'
import type { SchemaForm, SchemaFormField } from './form-file.ts'
import { FormLeft } from './left.ts'
import { type FormMarkupWriter, onceSent } from './markup.ts'
import { formComponentScaffold } from './scaffold.ts'
import { isWords } from './type.ts'

const WRITE = 'the form as `export const Name = defineForm({ … }, ({ fields, submit, sent }) => …)`'

const left = (reason: string, write = WRITE) => new FormLeft(reason, write)

/** What is told apart in code: a string, a template, a comment, or neither. */
const squashed = (text: string) => text.replace(/\s+/g, ' ').trim()

/** The scaffold's body, which draws the form as it is drawn without one. */
const scaffoldBody = (text: string) => squashed(text.slice(text.indexOf('return (')))
const SCAFFOLD = scaffoldBody(formComponentScaffold('x', './x.form.ts'))
const PAGES =
  /\{pages\.map\(\((\w+)\) => \(\s*<FormPage page=\{\1\}>\s*\{\1\.groups\.map\(\((\w+)\) => \(\s*<FormGroup group=\{\2\}>\s*\{\2\.fields\}\s*<\/FormGroup>\s*\)\)\}\s*<\/FormPage>\s*\)\)\}/g
const HEADING =
  /\{library\?\.heading \? <h2 class="crombolo-form__heading">\{library\.heading\}<\/h2> : null\}\s*/g
const INTRODUCTION =
  /\{library\?\.introduction \? \(\s*<div class="crombolo-form__introduction">\{library\.introduction\}<\/div>\s*\) : null\}\s*/g

const COMPONENT =
  /^export default function\s*(\w*)\(\s*\{([^{}]*)\}\s*(?::[^{]*?)?\)\s*(?::\s*[\w.]+\s*)?\{\n([\s\S]*?)\n\}[ \t]*$/m
const IMPORT = /^import\s[\s\S]*?\sfrom\s*(['"])((?:(?!\1)[^\n])+)\1;?[ \t]*\n/gm

/** What of a field's definition is the same on a form's type, and what each other is there. */
const SAME = new Set([
  'alias',
  'caption',
  'mandatory',
  'sensitive',
  'autocomplete',
  'maxlength',
  'min',
  'max',
  'step',
  'accept',
  'multiple',
  'mandatoryMessage',
])
const RENAMED: Readonly<Record<string, string>> = {
  helpText: 'help',
  pattern: 'regex',
  patternMessage: 'regexMessage',
}

/** Whether a component is the scaffold's, drawing the form as `<Form>` does by itself. */
export const isScaffold = (source: string): boolean => {
  const code = source.slice(source.indexOf('export default'))
  return scaffoldBody(code) === SCAFFOLD
}

/** Lines written out in place of something in the middle of a line of code, indented as it is. */
const inPlace = (code: string, at: number, lines: readonly string[]) => {
  const start = code.lastIndexOf('\n', at - 1) + 1
  const indent = /^[ \t]*/.exec(code.slice(start, at))?.[0] ?? ''
  return lines.map((line, n) => (n === 0 || !line ? line : indent + line)).join('\n')
}

const replacing = (code: string, find: RegExp, lines: () => readonly string[]) =>
  code.replace(find, (...args) => inPlace(code, args.at(-2) as number, lines()))

/** The parts of a component's code, comments and quoted text blanked: what it names is looked for there. */
const bare = (code: string) =>
  code
    .replace(/\{\/\*[\s\S]*?\*\/\}|\/\*[\s\S]*?\*\/|(?<![:\w])\/\/[^\n]*/g, (text) =>
      text.replace(/[^\n]/g, ' '),
    )
    .replace(/(?<!\w)(?:'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")/g, (text) =>
      ' '.repeat(text.length),
    )

export interface OwnComponent {
  /** Its text. */
  source: string
  /** Its form's file and other modules, as its imports name them, that the new form does not need. */
  drops(from: string): boolean
  /** An import of a module of the site's, as the new form's file names it. */
  follows(from: string): string
}

/** The markup of a form with a component of its own, `components/forms/<alias>.tsx`. */
export function componentMarkup(
  form: SchemaForm,
  fields: readonly SchemaFormField[],
  { source, drops, follows }: OwnComponent,
  writer: FormMarkupWriter,
  tag: string,
): SiteFormMarkup {
  const found = COMPONENT.exec(source)
  if (!found)
    throw left(
      'its component is not written as `export default function Name({ fields, submit }: …) { … }`, so its markup cannot be carried over',
    )
  if (form.theme)
    throw left(
      `it has the theme "${form.theme}", a class on the form's own element, and a component of its own`,
      `${WRITE}, with the theme's class on an element of its markup`,
    )
  const [whole, name = '', given = '', written = ''] = found
  const before = source.slice(0, found.index)
  let after = source.slice(found.index + whole.length)
  const takes = given
    .split(',')
    .map((one) => one.trim())
    .filter(Boolean)
  const others = takes.filter((one) => !['fields', 'submit', 'pages', 'library'].includes(one))
  if (others.includes('form'))
    throw left('its component uses `form`, the definition a form no longer has')
  if (others.length > 0)
    throw left(`its component takes \`${others.join('`, `')}\`, which a form's markup is not given`)

  let body = written.replace(HEADING, '').replace(INTRODUCTION, '')
  const outside = () => bare(`${body}\n${after}`)
  if (/\blibrary\b/.test(outside()))
    throw left(
      "its component places a Library form's heading and introduction itself, which are the page's to draw now",
    )
  body = replacing(body, PAGES, () => writer.pages())
  if (/\bpages\b|\bFormPage\b|\bFormGroup\b/.test(outside()))
    throw left(
      'its component uses `pages`, `<FormPage>` or `<FormGroup>` other than as it was first written, and a form has no pages or groups now',
    )

  // The button, in the frame it had.
  body = replacing(body, /(?<!=)\{submit\}/g, () => writer.submit())
  const buttons = bare(body).match(/\bsubmit\b/g)?.length ?? 0
  const drawn = body.match(/\{submit\(/g)?.length ?? 0
  if (buttons !== drawn || /\bsubmit\b/.test(bare(after)))
    throw left('its component uses `submit` other than as `{submit}`')
  if (drawn === 0 && (form.submitLabel || writer.handed))
    throw left('its component does not place `{submit}`, and the button has words of its own')

  for (const field of fields) {
    const access = `fields\\.${field.alias}\\b`
    const uses = new RegExp(`\\b${access}`, 'g')
    if (isWords(field)) {
      body = replacing(body, new RegExp(`(?<!=)\\{${access}\\}`, 'g'), () => writer.field(field))
      if (uses.test(bare(body).replace(/\s+/g, ' ')))
        throw left(`its component uses parts of "${field.alias}", which is only words`)
      continue
    }
    if (writer.whole(field)) continue
    // Handed to code of its own, which may draw the input the form no longer draws as it was.
    const handed = new RegExp(`=\\{${access}(?:\\.input)?\\}`).test(body)
    if (
      writer.ownInput(field) &&
      handed &&
      (field.defaultValue !== undefined || /\.input\b/.test(bare(after)))
    )
      throw left(
        `its component hands "${field.alias}" to code of its own, and its input has more than its type says`,
      )
    if (writer.ownInput(field)) {
      const answers = new RegExp(`\\b${access}\\.(?:answer|values|field\\.\\w+)\\b`)
      if (field.defaultValue !== undefined && answers.test(bare(body)))
        throw left(
          `its component writes the input of "${field.alias}" itself, which has a value to begin with`,
        )
    }
    body = replacing(body, new RegExp(`(?<!=)\\{${access}\\}`, 'g'), () => writer.field(field))
    if (writer.ownInput(field) && field.type !== 'hidden')
      body = replacing(body, new RegExp(`(?<!=)\\{${access}\\.input\\}`, 'g'), () =>
        writer.input(field),
      )
    if (field.type === 'hidden' && !new RegExp(access).test(body))
      throw left(`its component does not place "${field.alias}", a hidden field`)
  }

  // A field reached some other way is drawn as the form draws it now.
  const changed = fields.filter((field) => isWords(field) || !writer.whole(field))
  const handedOn = /\bfields\b(?!\s*\??\.\s*\w)/.test(outside())
  if (handedOn && changed.length > 0)
    throw left(
      `its component takes its fields other than by name, \`fields.${changed[0]?.alias}\`, and ${changed
        .map(({ alias }) => `"${alias}"`)
        .join(', ')} ${changed.length === 1 ? 'is' : 'are'} drawn with more than its type says`,
    )

  const definitions = (code: string) =>
    code.replace(/\.field\b(?:(\s*\??\.\s*)(\w+))?/g, (all, dot?: string, said?: string) => {
      if (dot === undefined || said === undefined)
        throw left("its component hands a field's definition on whole, which is another now")
      if (SAME.has(said)) return all
      const now = RENAMED[said]
      if (now) return `.field${dot}${now}`
      throw left(`its component reads \`field.${said}\`, which a field's type does not say`)
    })
  if (/\.settings\b/.test(outside()))
    throw left("its component reads a field's `settings`, which an extension's field had")
  body = definitions(body)
  after = definitions(after).replace(/\bFormFieldPart\b/g, 'FormField')

  const used = new Set<string>()
  const imports: string[] = []
  const gone = ['FormLayoutProps']
  for (const match of before.matchAll(IMPORT)) {
    const [statement, , from = ''] = match
    if (drops(from)) {
      gone.push(...(/\{([^}]*)\}/.exec(statement)?.[1] ?? '').split(',').map((one) => one.trim()))
      continue
    }
    if (from === '@crombolo/crombolo') {
      const names = /\{([^}]*)\}/.exec(statement)?.[1]?.split(',') ?? []
      const typed = /^import\s+type\b/.test(statement)
      for (const one of names) {
        const plain = one.trim().replace(/^type\s+/, '')
        if (!plain || ['FormGroup', 'FormPage', 'FormLayoutProps'].includes(plain)) continue
        const type = typed || /^\s*type\s/.test(one)
        used.add(`${type ? 'type ' : ''}${plain === 'FormFieldPart' ? 'FormField' : plain}`)
      }
      continue
    }
    imports.push(
      statement
        .trimEnd()
        .replace(
          /(['"])(?:(?!\1)[^\n])+\1(;?)$/,
          (_all, quote: string, end: string) => `${quotedPath(follows(from), quote)}${end}`,
        ),
    )
  }
  const above = before
    .replace(IMPORT, '')
    .trim()
    .replace(/\bFormFieldPart\b/g, 'FormField')
  after = after.trim()
  for (const one of gone.filter(Boolean))
    if (new RegExp(`\\b${one}\\b`).test(bare(`${above}\n${body}\n${after}`)))
      throw left(`its component uses \`${one}\` beyond typing what it is given`)
  if (name && name !== tag && new RegExp(`\\b${name}\\b`).test(bare(`${above}\n${body}\n${after}`)))
    throw left(`its component names itself, \`${name}\`, and is \`${tag}\` now`)
  if (new RegExp(`\\b(?:function|const|class|let)\\s+${tag}\\b`).test(`${above}\n${after}`))
    throw left(`its component's file has another \`${tag}\`, which is the form's name now`)

  const asWritten = /`[^`]*\n[^`]*`/.test(body)
  const lines = body.split('\n').map((line) => (asWritten ? line : line.replace(/^ {2}/, '')))
  const thanks = onceSent(writer.thanks()).map((line) => (asWritten ? `  ${line}` : line))
  const parts = writer.parts([...thanks, ...lines])
  return {
    ...parts,
    ...(asWritten ? { asWritten: true } : {}),
    given: parts.given.filter((one) => one !== 'submit' || drawn > 0),
    uses: [...(parts.uses ?? []), ...used],
    imports,
    ...(above ? { above } : {}),
    ...(after ? { after } : {}),
  }
}
