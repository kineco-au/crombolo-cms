/** What *Data* and *Head* show someone who edits pages (story 582), from a report's `tools`. Pure. */
import { longLanguage, shortLanguages } from './developer-tools-data-model.js'

const lower = (key) => String(key).toLowerCase()

const languagesOf = ({ values, language }) =>
  shortLanguages({
    language,
    properties: values.map(({ culture }) => ({ culture })),
    blocks: {},
    dictionary: [],
  })

function sourceOf({ from, culture, page }, short) {
  if (from === 'withheld') return {}
  if (from === 'nothing') return {}
  if (from === 'default') return { source: 'Default', tag: 'default' }
  if (from === 'ancestor') return { source: `Fallback from ${page}`, tag: 'fallback' }
  if (from === 'language') return { source: `Fallback from ${short(culture)}`, tag: 'fallback' }
  return { source: culture ? 'This page' : 'All languages' }
}

const shownText = ({ from, text }) =>
  from === 'withheld'
    ? { text: 'Withheld', muted: true }
    : from === 'nothing'
      ? { text: 'Empty', muted: true }
      : { text: text ?? '' }

/**
 * The page's own fields, and what it shows of other pages and the Library. Which those are, for a page
 * an app draws, is what it said it has `drawn` (story 827).
 */
export function valuesShown({ page, tools, app }) {
  const { targets, values, language, marks } = tools
  const drawn = app && new Set((app.drawn ?? []).map((mark) => marks[mark]))
  const short = languagesOf(tools)
  const isOwn = ({ target }) =>
    target === undefined || lower(targets[target].key) === lower(page.key)
  // With one language there is none to tell apart.
  const sourced = (value) =>
    value.from === 'own' && !language ? { source: 'This page' } : sourceOf(value, short)
  return {
    own: values.filter(isOwn).map((value) => ({
      name: value.name,
      target: value.target,
      ...shownText(value),
      ...sourced(value),
    })),
    others: values
      .filter((value) => !isOwn(value) && (!drawn || drawn.has(value.target)))
      .map((value) => ({
        name: value.name,
        target: value.target,
        ...shownText(value),
        page: targets[value.target].page,
      })),
  }
}

const MISSING = { title: 'Title', description: 'Description', sharing: 'Sharing picture' }

const SHARED = {
  'og:title': 'Sharing title',
  'og:description': 'Sharing description',
  'og:image': 'Sharing picture',
}

/** What a page tells search engines and sharing sites, each once, and what it does not. */
export function headShown({ tools }) {
  const { entries, missing } = tools.head
  const of = (kind) => entries.filter((one) => one.kind === kind)
  const named = ({ target }) =>
    target === undefined ? {} : { target, name: tools.targets[target].name }
  const row = (label) => (one) => ({ label, text: one.text, ...named(one) })
  const languages = of('language').filter(({ name }) => name !== 'x-default')
  return {
    missing: missing.map(({ kind, target }) => ({ label: MISSING[kind], target })),
    said: [
      ...of('title').map(row('Title')),
      ...of('description').map(row('Description')),
      ...of('canonical').map(row('Address')),
      ...(languages.length > 0
        ? [{ label: 'Languages', text: languages.map(({ name }) => longLanguage(name)).join(', ') }]
        : []),
      ...of('sharing')
        .filter(({ name }) => name in SHARED)
        .map((one) => row(SHARED[one.name])(one)),
      ...of('structuredData').map(row('Structured data')),
    ],
  }
}
