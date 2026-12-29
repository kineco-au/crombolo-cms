/**
 * One built-in editor's value as another keeps it, where nothing is lost by it (story 975).
 * docs/schema-as-code.md, "A field given another editor".
 */
import { BLOCK_EDITORS } from './blocks.ts'
import { editorAlias18 } from './data-type-format.ts'
import { normaliseUuid, type ValueStorageTypeName } from './object-types.ts'
import { dateFromText, RICH_TEXT_EDITOR_ALIAS, toEditorValue } from './property-values.ts'

export interface EditorSettings {
  editor: string
  config?: Readonly<Record<string, unknown>>
}

/** Why a value can't be another editor's; `message` finishes "a value of it that …". */
export class ValueNotKept extends Error {}

type Family =
  | 'text'
  | 'html'
  | 'number'
  | 'yes-no'
  | 'date'
  | 'lines'
  | 'choices'
  | 'choice'
  | 'colour'

const FAMILIES: Readonly<Record<string, Family>> = {
  'Umbraco.TextBox': 'text',
  'Umbraco.TextArea': 'text',
  'Umbraco.MarkdownEditor': 'text',
  'Umbraco.EmailAddress': 'text',
  'Umbraco.Plain.String': 'text',
  'Umbraco.Label': 'text',
  'Umbraco.RichText': 'html',
  'Umbraco.Integer': 'number',
  'Umbraco.Decimal': 'number',
  'Umbraco.TrueFalse': 'yes-no',
  'Umbraco.DateTime': 'date',
  'Umbraco.DateOnly': 'date',
  'Umbraco.TimeOnly': 'date',
  'Umbraco.DateTimeUnspecified': 'date',
  'Umbraco.DateTimeWithTimeZone': 'date',
  'Umbraco.MultipleTextstring': 'lines',
  'Umbraco.Tags': 'choices',
  'Umbraco.CheckBoxList': 'choices',
  'Umbraco.DropDown.Flexible': 'choices',
  'Umbraco.RadioButtonList': 'choice',
  'Umbraco.ColorPicker.EyeDropper': 'colour',
}

/** Editors with a value of a shape no other built-in one has. */
const APART: ReadonlySet<string> = new Set([
  'Umbraco.BlockGrid',
  'Umbraco.BlockList',
  'Umbraco.ColorPicker',
  'Umbraco.ContentPicker',
  'Umbraco.DocumentPicker.Multiple',
  'Umbraco.ElementPicker',
  'Umbraco.EntityDataPicker',
  'Umbraco.ImageCropper',
  'Umbraco.MediaPicker3',
  'Umbraco.MemberGroupPicker',
  'Umbraco.MemberPicker',
  'Umbraco.MemberPicker.Multiple',
  'Umbraco.MultiNodeTreePicker',
  'Umbraco.MultiUrlPicker',
  'Umbraco.SingleBlock',
  'Umbraco.Slider',
  'Umbraco.UploadField',
  'Umbraco.UserPicker',
  'Crombolo.Commerce.Collection',
  'Crombolo.Commerce.Products',
  'Crombolo.FormPicker',
])

/** The split-off editors that hold one of what the one they came from holds many of. */
const SINGLE: ReadonlySet<string> = new Set([
  'Umbraco.DropDown.Single',
  'Umbraco.MediaPicker.Single',
  'Umbraco.UrlPicker.Single',
])
const SLIDER_RANGE = 'Umbraco.Slider.Range'
/** Whether one that shares its values' shape holds less than `from` does. */
const holdsLess = (from: string, to: string) =>
  (SINGLE.has(to) && !SINGLE.has(from)) || (from === SLIDER_RANGE && to !== SLIDER_RANGE)

/** Every built-in editor with a value of its own. */
export const VALUE_EDITORS: readonly string[] = [
  ...Object.keys(FAMILIES),
  ...APART,
  ...SINGLE,
  SLIDER_RANGE,
]

const familyOf = (editor: string): Family | undefined => FAMILIES[editorAlias18(editor)]
export const isBuiltIn = (editor: string) =>
  familyOf(editor) !== undefined || APART.has(editorAlias18(editor))

/** Families a value may go between, where the value itself allows it. */
const GOES_TO: Readonly<Record<Family, readonly Family[]>> = {
  text: ['text', 'html', 'number', 'yes-no', 'date', 'lines', 'choice', 'colour'],
  html: ['html', 'text'],
  number: ['number', 'text', 'yes-no'],
  'yes-no': ['yes-no', 'number', 'text'],
  date: ['date', 'text'],
  lines: ['lines', 'text', 'choices'],
  choices: ['choices', 'choice', 'lines', 'text'],
  choice: ['choice', 'choices', 'text', 'lines'],
  colour: ['colour', 'text'],
}

/**
 * Whether values of one editor may be another's: `false` where none of them could be. An editor
 * that is not built in keeps what it is given, as nothing is known of its values.
 */
export function canRecast(from: string, to: string): boolean {
  if (editorAlias18(from) === editorAlias18(to)) return true
  if (!isBuiltIn(from) || !isBuiltIn(to)) return true
  const [a, b] = [familyOf(from), familyOf(to)]
  return a !== undefined && b !== undefined && GOES_TO[a].includes(b)
}

const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?$/
const WALL_CLOCK = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2})(?::(\d{2}))?)?$/
const TIME = /^(\d{2}:\d{2})(?::(\d{2}))?$/
const COLOUR = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i
const EMAIL = /^[^\s@]+@[^\s@]+$/

function textFrom(family: Family, editor: string, value: unknown): string {
  switch (family) {
    case 'html': {
      const { markup, blocks } = value as { markup: string; blocks: unknown }
      const held = (blocks as { contentData?: unknown[] } | null)?.contentData ?? []
      if (held.length > 0 || /[<&]/.test(markup))
        throw new ValueNotKept('has formatting a text field can’t hold')
      return markup
    }
    case 'date':
      return dateText(editor, value)
    case 'lines':
    case 'choices': {
      const list = value as string[]
      if (family === 'choices' && list.length > 1) throw new ValueNotKept('has more than one')
      if (list.some((one) => /[\r\n]/.test(one))) throw new ValueNotKept('has a line in two parts')
      return list.join('\n')
    }
    default:
      return String(value)
  }
}

/** A date or time as text, its zone left out only where it says none. */
function dateText(editor: string, value: unknown): string {
  if (editor === 'Umbraco.DateTime') return String(value)
  const { date, timeZone } = (value ?? {}) as { date?: string; timeZone?: string | null }
  const text = String(date ?? '')
  const [, day, minutes, seconds] =
    /^(\d{4}-\d{2}-\d{2})?T?(\d{2}:\d{2})?(?::(\d{2}))?/.exec(text) ?? []
  if (timeZone || editor === 'Umbraco.DateTimeWithTimeZone')
    throw new ValueNotKept('has a time zone')
  const time = minutes ? `${minutes}:${seconds ?? '00'}` : '00:00:00'
  if (editor === 'Umbraco.DateOnly') return day ?? text
  if (editor === 'Umbraco.TimeOnly') return time
  return `${day} ${time}`
}

function dateOf(editor: string, text: string): unknown {
  const said = text.trim()
  const clock = TIME.exec(said)
  if (editor === 'Umbraco.TimeOnly') {
    if (!clock) throw new ValueNotKept('is not a time')
    return { date: `${clock[1]}:${clock[2] ?? '00'}`, timeZone: null }
  }
  const [, day, minutes, seconds] = WALL_CLOCK.exec(said) ?? []
  const instant = day && dateFromText(said)
  if (!day || !instant || instant.toISOString().slice(0, 10) !== day)
    throw new ValueNotKept('is not a date')
  const time = `${minutes ?? '00:00'}:${seconds ?? '00'}`
  if (editor === 'Umbraco.DateTime') return `${day} ${time}`
  if (editor === 'Umbraco.DateOnly') {
    if (time !== '00:00:00') throw new ValueNotKept('has a time')
    return { date: day, timeZone: null }
  }
  if (editor === 'Umbraco.DateTimeWithTimeZone') throw new ValueNotKept('has no time zone')
  return { date: `${day}T${time}`, timeZone: null }
}

/** The names a list to choose from offers; undefined where it lists none. */
function offered(config: EditorSettings['config']): Set<string> | undefined {
  const items = config?.items
  if (!Array.isArray(items) || items.length === 0) return undefined
  return new Set(
    items.map((item) =>
      String(typeof item === 'object' && item ? (item as { value?: unknown }).value : item),
    ),
  )
}

function choicesIn(to: EditorSettings, list: string[]): string[] {
  const names = editorAlias18(to.editor) === 'Umbraco.Tags' ? undefined : offered(to.config)
  if (names && list.some((one) => !names.has(one)))
    throw new ValueNotKept('is not one of the options')
  return list
}

function numberFrom(to: string, value: string): number {
  const said = value.trim()
  const number = Number(said)
  if (!NUMBER.test(said) || said.replace(/[-.]/g, '').length > 15)
    throw new ValueNotKept('is not a number')
  if (to === 'Umbraco.Integer' && !Number.isInteger(number))
    throw new ValueNotKept('is not a whole number')
  if (Math.abs(number) > 2_147_483_647) throw new ValueNotKept('is too large a number')
  return number
}

function fromText(to: EditorSettings, family: Family, text: string): unknown {
  switch (family) {
    case 'number':
      return numberFrom(to.editor, text)
    case 'yes-no': {
      const said = text.trim().toLowerCase()
      if (['true', '1'].includes(said)) return true
      if (['false', '0'].includes(said)) return false
      throw new ValueNotKept('is neither yes nor no')
    }
    case 'date':
      return dateOf(to.editor, text)
    case 'lines':
      return text.split(/\r?\n/)
    case 'choices':
      return choicesIn(to, [text])
    case 'choice':
      return choicesIn(to, [text])[0]
    case 'colour':
      if (!COLOUR.test(text.trim())) throw new ValueNotKept('is not a colour')
      return text.trim()
    default:
      if (editorAlias18(to.editor) === 'Umbraco.EmailAddress' && !EMAIL.test(text))
        throw new ValueNotKept('is not an email address')
      return text
  }
}

/** Whether a value of one has to be read again to be the other's. */
export const isRecast = (from: string, to: string): boolean =>
  editorAlias18(from) !== editorAlias18(to) || holdsLess(from, to)

/**
 * `stored`, one editor's value, as another keeps it. An empty one is null. Throws `ValueNotKept`
 * where something of it would be lost, with why.
 */
export function recastValue(from: EditorSettings, to: EditorSettings, stored: unknown): unknown {
  if (stored === null || stored === undefined || stored === '') return null
  if (editorAlias18(from.editor) === editorAlias18(to.editor)) {
    if (!holdsLess(from.editor, to.editor)) return stored
    const held = toEditorValue(from.editor, stored)
    if (Array.isArray(held) && held.length > 1) throw new ValueNotKept('has more than one')
    const { from: least, to: most } = (held ?? {}) as { from?: unknown; to?: unknown }
    if (from.editor === SLIDER_RANGE && least !== most) throw new ValueNotKept('is a range')
    return stored
  }
  if (!isBuiltIn(from.editor) || !isBuiltIn(to.editor)) return stored
  if (!canRecast(from.editor, to.editor)) throw new ValueNotKept('is of another kind')
  const [a, b] = [familyOf(from.editor) as Family, familyOf(to.editor) as Family]
  const value = toEditorValue(from.editor, stored)
  if (Array.isArray(value)) {
    if (value.length === 0) return null
    const list = value.map(String)
    if (b === 'lines') return list
    if (b === 'choices') return choicesIn(to, list)
  }
  if (a === 'number' && b === 'yes-no' && Number(value) !== 0 && Number(value) !== 1)
    throw new ValueNotKept('is neither yes nor no')
  if (a === 'yes-no' && b === 'number') return value ? 1 : 0
  const text = textFrom(a, from.editor, value)
  if (editorAlias18(to.editor) === 'Umbraco.TextBox' && /[\r\n]/.test(text))
    throw new ValueNotKept('has more than one line')
  return fromText(to, b, text)
}

/** The storage a new data type of an editor has, wherever it is made. */
export function storageTypeFor(editorAlias: string): ValueStorageTypeName {
  switch (editorAlias) {
    case 'Umbraco.TextBox':
    case 'Umbraco.ContentPicker':
    case 'Umbraco.UploadField':
    case 'Umbraco.EmailAddress':
    // One form key, which is a UUID and never long.
    case 'Crombolo.FormPicker':
      return 'Nvarchar'
    case 'Umbraco.Integer':
    case 'Umbraco.TrueFalse':
      return 'Integer'
    case 'Umbraco.Decimal':
      return 'Decimal'
    case 'Umbraco.DateTime':
      return 'Date'
    default:
      return 'Ntext'
  }
}

/**
 * The storage a data type has once it is given `editor`: what it has where it keeps its editor,
 * or where that holds the new one's text as well.
 */
export function storageOnceGiven(
  editor: string,
  now: { editorAlias: string; dbType: string } | undefined,
): ValueStorageTypeName {
  const own = storageTypeFor(editor)
  if (!now) return own
  const same = editorAlias18(now.editorAlias) === editorAlias18(editor)
  const holds = own === 'Nvarchar' && now.dbType === 'Ntext'
  return same || holds ? (now.dbType as ValueStorageTypeName) : own
}

/** What a block type's field was and is; undefined where it is as it was. */
export type BlockFieldChange = (
  typeKey: string,
  alias: string,
) => { from: EditorSettings; to: EditorSettings } | undefined

type Loose = Record<string, unknown>
const isRecord = (value: unknown): value is Loose =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const parsedBlock = (value: unknown): Loose | undefined => {
  if (typeof value !== 'string') return isRecord(value) ? value : undefined
  try {
    const found = JSON.parse(value) as unknown
    return isRecord(found) ? found : undefined
  } catch {
    return undefined
  }
}

/**
 * A stored value with the fields of the blocks in it, at any depth, as `changeOf` says they are now:
 * the same value where none was changed. A block's field says which editor wrote it, so one already
 * converted is left. Throws `ValueNotKept` as `recastValue` does.
 */
export function recastBlocks(
  editor: string,
  value: unknown,
  changeOf: BlockFieldChange,
  recast: typeof recastValue = recastValue,
): unknown {
  const inText = (next: Loose) => (typeof value === 'string' ? JSON.stringify(next) : next)
  const held = parsedBlock(value)
  if (!held) return value
  if (editor === RICH_TEXT_EDITOR_ALIAS) {
    const blocks = held.blocks
    const next = recastBlocks('Umbraco.BlockList', blocks, changeOf, recast)
    return next === blocks ? value : inText({ ...held, blocks: next })
  }
  if (!BLOCK_EDITORS.has(editor)) return value
  let changed = false
  const fieldsOf = (data: unknown) => {
    if (!isRecord(data) || !Array.isArray(data.values)) return data
    const type = normaliseUuid(String(data.contentTypeKey ?? ''))
    const values = (data.values as Loose[]).map((field) => {
      const change = changeOf(type, String(field.alias))
      const wrote = typeof field.editorAlias === 'string' ? field.editorAlias : change?.from.editor
      let next = field
      if (change && wrote && wrote !== change.to.editor) {
        const from = wrote === change.from.editor ? change.from : { editor: wrote }
        const kept = recast(from, change.to, field.value)
        next = {
          ...field,
          editorAlias: change.to.editor,
          value: kept === null ? null : toEditorValue(change.to.editor, kept),
        }
      }
      const inside = recastBlocks(String(next.editorAlias ?? ''), next.value, changeOf, recast)
      if (inside !== next.value) next = { ...next, value: inside }
      if (next !== field) changed = true
      return next
    })
    return { ...data, values }
  }
  const lists = Object.fromEntries(
    ['contentData', 'settingsData'].flatMap((name) =>
      Array.isArray(held[name]) ? [[name, (held[name] as unknown[]).map(fieldsOf)]] : [],
    ),
  )
  return changed ? inText({ ...held, ...lists }) : value
}
