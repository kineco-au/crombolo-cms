/**
 * What the developer tools' Head shows (story 807), from a page's report: what is missing from its
 * head, and what is there with the component that wrote it. Pure.
 */
import { fileHref, valueText } from './developer-tools-model.js'

/** In the order they are listed. */
const LABELS = {
  title: 'Title',
  description: 'Description',
  canonical: 'Canonical',
  language: 'Languages',
  sharing: 'Sharing',
  structuredData: 'Structured data',
}

const textOf = (value) => (typeof value === 'string' ? value : valueText(value))

/** The component a drawing is of, with its file's editor; undefined for a number the report has not. */
function writerOf(components, id) {
  for (const one of components) {
    if (one.drawings.some((drawing) => drawing.id === id))
      return { name: one.name, href: fileHref(one.file) }
    const found = writerOf(one.children, id)
    if (found) return found
  }
  return undefined
}

const missingRow = (one, by) => {
  if (one.kind === 'language') return { label: `Link to ${one.name ?? one.culture}` }
  if (one.kind !== 'structuredData') return { label: LABELS[one.kind] }
  return { label: LABELS[one.kind], broken: `Stops at line ${one.line}`, by: by(one.by) }
}

/**
 * The rows of each list. One in the head has its text, or for languages and sharing what each
 * component wrote together: `pairs` of a language and its address, or `names`.
 */
export function headRows(report) {
  const { tools } = report
  const fieldAt = (target) =>
    target === undefined ? {} : { field: { target, name: tools.targets[target].name } }
  const { missing = [], entries = [] } = report.head ?? {}
  const by = (id) => writerOf(report.components, id)
  const rows = Object.entries(LABELS).flatMap(([kind, label]) => {
    const of = entries.filter((one) => one.kind === kind)
    if (kind !== 'language' && kind !== 'sharing')
      return of.map((one) => ({
        label,
        text: textOf(one.value),
        mono: kind === 'canonical',
        by: by(one.by),
        ...fieldAt(tools?.head.entries[entries.indexOf(one)]?.target),
      }))
    return [...new Set(of.map((one) => one.by))].map((id) => {
      const own = of.filter((one) => one.by === id)
      return {
        label,
        ...(kind === 'language'
          ? { pairs: own.map(({ name, value }) => [name, textOf(value)]) }
          : { names: [...new Set(own.map(({ name }) => name))] }),
        by: by(id),
      }
    })
  })
  const add = ({ kind }) => fieldAt(tools?.head.missing.find((one) => one.kind === kind)?.target)
  return { missing: missing.map((one) => ({ ...missingRow(one, by), ...add(one) })), rows }
}
