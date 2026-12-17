/**
 * A data type's editor and settings as Umbraco 19 has them, and as 18.2 had them
 * (story 630). `docs/data-model.md` has the table. Converting twice changes nothing.
 */

export interface DataTypeSettings {
  editor: string
  editorUi?: string | null
  config: Record<string, unknown>
}

type Config = Record<string, unknown>

const DROPDOWN = 'Umbraco.DropDown.Flexible'
const DROPDOWN_SINGLE = 'Umbraco.DropDown.Single'
const MEDIA = 'Umbraco.MediaPicker3'
export const SINGLE_MEDIA_PICKER_EDITOR_ALIAS = 'Umbraco.MediaPicker.Single'
const LINKS = 'Umbraco.MultiUrlPicker'
const LINK_SINGLE = 'Umbraco.UrlPicker.Single'
const SLIDER = 'Umbraco.Slider'
const SLIDER_RANGE = 'Umbraco.Slider.Range'
const LABEL = 'Umbraco.Label'

/** Both media pickers: the one that holds several, and the one that holds one. */
export const MEDIA_PICKER_EDITORS: ReadonlySet<string> = new Set([
  MEDIA,
  SINGLE_MEDIA_PICKER_EDITOR_ALIAS,
])

/** Each editor 19 split off, and the one it came from, whose values it stores. */
const SPLIT_FROM: Readonly<Record<string, string>> = {
  [DROPDOWN_SINGLE]: DROPDOWN,
  [SINGLE_MEDIA_PICKER_EDITOR_ALIAS]: MEDIA,
  [LINK_SINGLE]: LINKS,
  [SLIDER_RANGE]: SLIDER,
  'Umbraco.Label.Integer': LABEL,
  'Umbraco.Label.BigInt': LABEL,
  'Umbraco.Label.Decimal': LABEL,
  'Umbraco.Label.DateTime': LABEL,
  'Umbraco.Label.Time': LABEL,
  'Umbraco.Label.Text': LABEL,
}

/** The screens that go with them. */
const UI: Readonly<Record<string, string>> = {
  [DROPDOWN]: 'Umb.PropertyEditorUi.Dropdown',
  [DROPDOWN_SINGLE]: 'Umb.PropertyEditorUi.Dropdown.Single',
  [MEDIA]: 'Umb.PropertyEditorUi.MediaPicker',
  [SINGLE_MEDIA_PICKER_EDITOR_ALIAS]: 'Umb.PropertyEditorUi.MediaPicker.Single',
  [LINKS]: 'Umb.PropertyEditorUi.MultiUrlPicker',
  [LINK_SINGLE]: 'Umb.PropertyEditorUi.UrlPicker.Single',
  [SLIDER]: 'Umb.PropertyEditorUi.Slider',
  [SLIDER_RANGE]: 'Umb.PropertyEditorUi.Slider.Range',
  [LABEL]: 'Umb.PropertyEditorUi.Label',
  ...Object.fromEntries(
    ['Integer', 'BigInt', 'Decimal', 'DateTime', 'Time', 'Text'].map((type) => [
      `Umbraco.Label.${type}`,
      `Umb.PropertyEditorUi.Label.${type}`,
    ]),
  ),
}

/** Each split-off editor by its own name and its screen's. */
export const SPLIT_EDITORS: ReadonlyMap<string, string> = new Map(
  Object.keys(SPLIT_FROM).flatMap((editor) => [
    [editor, editor],
    [UI[editor] as string, editor],
  ]),
)

/** The settings 19 took away or renamed, as 18.2 has them. */
export const SETTINGS_18: ReadonlySet<string> = new Set([
  'multiple',
  'enableRange',
  'umbracoDataValueType',
  'min',
  'max',
  'minVal',
  'maxVal',
  'minNumber',
  'maxNumber',
])

const OLDER_UI: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(SPLIT_FROM).map(([editor, from]) => [UI[editor], UI[from] as string]),
)

const LABEL_FOR_VALUE: Readonly<Record<string, string>> = {
  INT: 'Umbraco.Label.Integer',
  BIGINT: 'Umbraco.Label.BigInt',
  DECIMAL: 'Umbraco.Label.Decimal',
  DATETIME: 'Umbraco.Label.DateTime',
  DATE: 'Umbraco.Label.DateTime',
  TIME: 'Umbraco.Label.Time',
  TEXT: 'Umbraco.Label.Text',
  JSON: 'Umbraco.Label.Text',
  XML: 'Umbraco.Label.Text',
}

const VALUE_OF_LABEL: Readonly<Record<string, string>> = {
  [LABEL]: 'STRING',
  'Umbraco.Label.Integer': 'INT',
  'Umbraco.Label.BigInt': 'BIGINT',
  'Umbraco.Label.Decimal': 'DECIMAL',
  'Umbraco.Label.DateTime': 'DATETIME',
  'Umbraco.Label.Time': 'TIME',
  'Umbraco.Label.Text': 'TEXT',
}

interface RangeNames {
  min: string
  max: string
  range: 'validationRange' | 'validationLimit'
  /** Whether a minimum of 0 is a real one, rather than none. */
  zeroIsMinimum?: boolean
}

const NUMBER: RangeNames = { min: 'min', max: 'max', range: 'validationRange' }
const SLIDER_VALUES: RangeNames = {
  min: 'minVal',
  max: 'maxVal',
  range: 'validationRange',
  zeroIsMinimum: true,
}
const PICKS: RangeNames = { min: 'minNumber', max: 'maxNumber', range: 'validationLimit' }

const RANGES: Readonly<Record<string, RangeNames>> = {
  'Umbraco.Integer': NUMBER,
  'Umbraco.Decimal': NUMBER,
  [SLIDER]: SLIDER_VALUES,
  [SLIDER_RANGE]: SLIDER_VALUES,
  'Umbraco.MultipleTextstring': { min: 'min', max: 'max', range: 'validationLimit' },
  [LINKS]: PICKS,
  'Umbraco.MultiNodeTreePicker': PICKS,
}

const isRecord = (value: unknown): value is Config =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const numberOf = (value: unknown): number | undefined => {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof number === 'number' && Number.isFinite(number) ? number : undefined
}

const on = (value: unknown): boolean => String(value).toLowerCase() === 'true'

const without = (config: Config, ...keys: string[]): Config =>
  Object.fromEntries(Object.entries(config).filter(([key]) => !keys.includes(key)))

/** `min` and `max` under their old names as one range; the same object where it has neither. */
function toRange(
  config: Config,
  names: { min: string; max: string; range: string },
  zero: boolean,
) {
  if (!(names.min in config) && !(names.max in config)) return config
  const bound = (value: unknown, zeroIsNone: boolean) => {
    const number = numberOf(value)
    return number === 0 && zeroIsNone ? undefined : number
  }
  const min = bound(config[names.min], !zero)
  const max = bound(config[names.max], names.range === 'validationRange' || !zero)
  const rest = without(config, names.min, names.max, names.range)
  if (min === undefined && max === undefined) return rest
  return {
    ...rest,
    [names.range]: {
      ...(min === undefined ? {} : { min }),
      ...(max === undefined ? {} : { max }),
    },
  }
}

function fromRange(config: Config, names: { min: string; max: string; range: string }): Config {
  const range = config[names.range]
  if (!isRecord(range)) return config
  return {
    ...without(config, names.range),
    ...(range.min === undefined || range.min === null ? {} : { [names.min]: range.min }),
    ...(range.max === undefined || range.max === null ? {} : { [names.max]: range.max }),
  }
}

/** What 19 calls one of 18.2's settings; undefined where an editor of its own replaced it. */
export function currentSettingName(editor: string, setting: string): string | undefined {
  const names = RANGES[editor]
  if (names && (setting === names.min || setting === names.max)) return names.range
  const chooses =
    (editor === MEDIA && setting === 'multiple') ||
    (editor === SLIDER && setting === 'enableRange') ||
    (editor === LABEL && setting === 'umbracoDataValueType')
  return chooses ? undefined : setting
}

const AREA = { min: 'minAllowed', max: 'maxAllowed', range: 'validationLimit' }

/** A grid's config with each block's areas changed; the same object where none is. */
function withAreas(config: Config, change: (area: Config) => Config): Config {
  if (!Array.isArray(config.blocks)) return config
  let changed = false
  const blocks = config.blocks.map((block: unknown) => {
    if (!isRecord(block) || !Array.isArray(block.areas)) return block
    const areas = block.areas.map((area: unknown) => {
      const next = isRecord(area) ? change(area) : area
      if (next !== area) changed = true
      return next
    })
    return { ...block, areas }
  })
  return changed ? { ...config, blocks } : config
}

/** The editor and settings these mean in 19's format; the same object when they are in it. */
export function currentDataType<T extends DataTypeSettings>(dataType: T): T {
  const { editor: was, config: given } = dataType
  let editor = was
  let config = given
  if (was === DROPDOWN && !on(given.multiple)) {
    // Left out means one, as 18.2 has it: a dropdown of several says `multiple`.
    editor = DROPDOWN_SINGLE
    config = without(given, 'multiple')
  } else if (was === MEDIA && 'multiple' in given) {
    if (on(given.multiple)) config = without(given, 'multiple')
    else {
      editor = SINGLE_MEDIA_PICKER_EDITOR_ALIAS
      config = without(given, 'multiple', 'validationLimit')
    }
  } else if (was === LINKS && numberOf(given.maxNumber) === 1) {
    editor = LINK_SINGLE
    config = without(given, 'minNumber', 'maxNumber')
  } else if (was === SLIDER && 'enableRange' in given) {
    if (on(given.enableRange)) editor = SLIDER_RANGE
    config = without(given, 'enableRange')
  } else if (was === LABEL && 'umbracoDataValueType' in given) {
    editor = LABEL_FOR_VALUE[String(given.umbracoDataValueType).toUpperCase()] ?? LABEL
    config = without(given, 'umbracoDataValueType')
  }
  const names = RANGES[editor]
  if (names) config = toRange(config, names, names.zeroIsMinimum === true)
  if (editor === 'Umbraco.BlockGrid')
    config = withAreas(config, (area) => toRange(area, AREA, true))
  if (editor === was && config === given) return dataType
  // A screen of the site's own stays: only the editor's usual one changes with it.
  const ui = dataType.editorUi === UI[was] && editor !== was ? UI[editor] : dataType.editorUi
  return {
    ...dataType,
    editor,
    config,
    ...(dataType.editorUi === undefined ? {} : { editorUi: ui }),
  }
}

/** The name 18.2 has for an editor. */
export const editorAlias18 = (editor: string): string => SPLIT_FROM[editor] ?? editor

/** The name 18.2 has for an editor's screen. */
export const editorUiAlias18 = (ui: string): string => OLDER_UI[ui] ?? ui

/** The editor and settings as 18.2 had them, which the schema files' presets and flags are written over. */
export function dataTypeFor18<T extends DataTypeSettings>(dataType: T): T {
  const { editor } = dataType
  let config = dataType.config
  const names = RANGES[editor]
  if (names) config = fromRange(config, names)
  if (editor === 'Umbraco.BlockGrid') config = withAreas(config, (area) => fromRange(area, AREA))
  if (editor === DROPDOWN_SINGLE) config = { ...config, multiple: false }
  else if (editor === MEDIA) config = { ...config, multiple: true }
  else if (editor === SINGLE_MEDIA_PICKER_EDITOR_ALIAS)
    config = { ...config, multiple: false, validationLimit: { min: 0, max: 1 } }
  else if (editor === LINK_SINGLE) config = { ...config, minNumber: 0, maxNumber: 1 }
  else if (editor === SLIDER || editor === SLIDER_RANGE)
    config = { ...config, enableRange: editor === SLIDER_RANGE }
  const valueType = VALUE_OF_LABEL[editor]
  if (valueType) config = { ...config, umbracoDataValueType: valueType }
  return {
    ...dataType,
    editor: editorAlias18(editor),
    config,
    ...(typeof dataType.editorUi === 'string'
      ? { editorUi: editorUiAlias18(dataType.editorUi) }
      : {}),
  }
}
