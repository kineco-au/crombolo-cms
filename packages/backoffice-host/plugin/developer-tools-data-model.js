/** What the developer tools' Data shows (story 801), from a page's report. Pure. */
import { isWithheld, typeOf, valueText } from './developer-tools-model.js'

const languageName = (culture, type) => {
  try {
    return (
      new Intl.DisplayNames(['en'], { type: 'language', languageDisplay: 'standard' }).of(type) ??
      culture
    )
  } catch {
    return culture
  }
}

/** `Spanish (Spain)`, or the code where it has no name. */
export const longLanguage = (culture) => languageName(culture, culture)

const languageOf = (culture) => culture.split('-')[0].toLowerCase()

/** Every language the report's data names. */
const languagesIn = (data) => {
  const blocks = Object.values(data.blocks)
  const properties = [data, ...blocks, ...blocks.flatMap(({ settings }) => settings ?? [])].flatMap(
    (one) => one.properties,
  )
  const named = [
    data.language,
    ...properties.map(({ culture }) => culture),
    ...data.dictionary.flatMap(({ wanted, culture }) => [wanted, culture]),
  ]
  return new Map(named.flatMap((culture) => (culture ? [[culture.toLowerCase(), culture]] : [])))
}

/** Names a language `Spanish`, or `Spanish (Mexico)` where the report has another Spanish. */
export function shortLanguages(data) {
  const all = [...languagesIn(data).values()]
  return (culture) =>
    all.filter((one) => languageOf(one) === languageOf(culture)).length > 1
      ? longLanguage(culture)
      : languageName(culture, languageOf(culture))
}

/** A value on its own, a text without quotes; `kind` says how it is set: `text`, `code` or `none`. */
export function shownValue(value) {
  if (value === null) return { text: 'Nothing', kind: 'none' }
  if (isWithheld(value)) return { text: 'Withheld', kind: 'none' }
  if (typeof value === 'string') return { text: value, kind: 'text' }
  if (value.$ === 'text')
    return { text: `${value.start}… (${value.length} characters)`, kind: 'text' }
  return { text: valueText(value), kind: value.$ === 'blocks' ? 'text' : 'code' }
}

/** Where a value came from: `tag` is set apart, `fallback` or `default`. */
function sourceOf({ from, culture, page }, short) {
  if (from === 'nothing') return {}
  if (from === 'default') return { source: 'Default', tag: 'default' }
  if (from === 'ancestor') return { source: `Fallback from ${page}`, tag: 'fallback' }
  const language = culture ? short(culture) : 'All languages'
  return from === 'language'
    ? { source: `Fallback from ${language}`, tag: 'fallback' }
    : { source: language }
}

const rowsOf = (properties, short) =>
  properties.map((property) => ({
    name: property.alias,
    ...shownValue(property.value),
    ...sourceOf(property, short),
  }))

/** What a type is called, as something of it that was drawn says. */
function typeNameIn(components, key) {
  for (const { drawings, children } of components) {
    const of = drawings.find((drawing) => drawing.of?.key === key)?.of
    const found = of ? typeOf(of) : typeNameIn(children, key)
    if (found) return found
  }
  return undefined
}

const titled = (...parts) => parts.filter(Boolean).join(' · ')

/** Each block a selected node drew, with its values; none for a node that is not a block. */
function blocksOf(node, data, short) {
  const drawings = node?.drawings ?? []
  return drawings.flatMap(({ of }, index) => {
    const block = of?.kind === 'block' ? data.blocks[of.key] : undefined
    if (!block) return []
    const { settings } = block
    const name = drawings.length > 1 ? node.labels[index] : node.component.name
    return [
      { title: titled(name, typeOf(of)), rows: rowsOf(block.properties, short) },
      ...(settings?.properties.length
        ? [{ title: 'Settings', rows: rowsOf(settings.properties, short) }]
        : []),
    ]
  })
}

function renderOf({ language, visitor, settings }) {
  const signedIn = visitor && titledGroups(visitor.groups)
  return [
    ...(language ? [{ name: 'Language', text: longLanguage(language) }] : []),
    { name: 'Visitor', text: signedIn ?? 'Signed out' },
    ...(settings.length > 0 ? [{ name: 'Settings read', aliases: settings }] : []),
  ]
}

const titledGroups = (groups) => (groups.length > 0 ? `Member of ${groups.join(', ')}` : 'Member')

/**
 * The lists shown, each a title and its rows, and `render`, what else the page read. With a block
 * selected they are the block's alone.
 */
export function dataShown(report, node) {
  const { data, page } = report
  if (!data) return { lists: [], words: [], render: undefined }
  const short = shortLanguages(data)
  const blocks = blocksOf(node, data, short)
  if (blocks.length > 0) return { lists: blocks, words: [], render: undefined }
  return {
    lists: [
      {
        title: titled(page.name, typeNameIn(report.components, page.key) ?? page.type),
        rows: rowsOf(data.properties, short),
      },
    ],
    render: renderOf(data),
    words: data.dictionary.map(({ key, value, wanted, culture }) => ({
      name: key,
      ...shownValue(value),
      ...(wanted && culture?.toLowerCase() !== wanted.toLowerCase()
        ? { source: `No words in ${short(wanted)}`, tag: 'fallback' }
        : {}),
    })),
  }
}
