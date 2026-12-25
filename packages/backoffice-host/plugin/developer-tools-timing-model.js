/**
 * What the developer tools' Timing shows (story 804), from a page's report: each component with
 * its time over every place it was drawn, slowest first, and the lookups it made. Pure.
 */
import { byKey, drawingName, treeOf, valueText } from './developer-tools-model.js'

const LEAST_BAR = 2

/** To a tenth below ten, where a whole number says little; nothing for what never answered. */
export const tookWords = (ms) =>
  ms === null ? '' : `${ms < 10 ? Math.round(ms * 10) / 10 : Math.round(ms)} ms`

const inQuotes = (text) =>
  `'${JSON.stringify(text).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`

/** A lookup as it is written in code. */
export function lookupText({ kind, name, args }) {
  if (kind === 'search') return `search ${args.map(valueText).join(', ')}`
  const given = args.map((arg) => (typeof arg === 'string' ? inQuotes(arg) : valueText(arg)))
  if (kind === 'site') return `site().${name}(${given.join(', ')})`
  return `query ${name}${given.length > 0 ? `(${given.join(', ')})` : ''}`
}

/** Together, or null where one of them never answered. */
const summed = (times) => (times.includes(null) ? null : times.reduce((total, ms) => total + ms, 0))

/** What never answered took longest. */
const slowestFirst = (a, b) => {
  if (a.ms === b.ms) return 0
  if (a.ms === null) return -1
  return b.ms === null ? 1 : b.ms - a.ms
}

/** How long a row's bar is beside the longest, in hundredths. */
const barOf = (ms, most) =>
  ms === null ? 100 : Math.max(LEAST_BAR, Math.round((ms / (most || 1)) * 100))

function lookupsOf(made) {
  const count = made.reduce((total, one) => total + one.count, 0)
  if (count === 0) return {}
  const listed = made.flatMap(({ lookups }) => lookups).sort(slowestFirst)
  const ms = made.reduce((total, one) => total + one.ms, 0)
  return {
    summary: `${count} ${count === 1 ? 'lookup' : 'lookups'}, ${tookWords(ms)}`,
    lookups: [
      ...listed.map((one) => ({ text: lookupText(one), time: tookWords(one.ms) })),
      ...(count > listed.length ? [{ text: `…${count - listed.length} more`, time: '' }] : []),
    ],
  }
}

/** The tree's nodes, each once: a list, not each of its drawings, with what is in them. */
const everyNode = (nodes) =>
  nodes.flatMap((node) => [...(node.item ? [] : [node]), ...everyNode(node.children)])

/** The tab's rows and total, or undefined for a report made before it. */
export function timingOf(report) {
  const { timing } = report
  if (!timing) return undefined
  const madeBy = new Map(timing.lookups.map((one) => [one.by, one]))
  const rows = new Map()
  for (const node of everyNode(treeOf(report))) {
    const { name, file, extension } = node.component
    const key = `timing:${name}@${file ?? extension ?? ''}`
    const row = rows.get(key) ?? { key, name, nodes: [], items: [] }
    rows.set(key, row)
    row.nodes.push(node.key)
    for (const drawing of node.drawings)
      row.items.push({
        id: drawing.id,
        ms: drawing.ms,
        text: drawingName(node.component, drawing, row.items.length),
      })
  }
  const all = [...rows.values()].map(({ key, name, nodes, items }) => ({
    key,
    nodes,
    name: items.length > 1 ? `${name} × ${items.length}` : name,
    ms: summed(items.map(({ ms }) => ms)),
    items: items.length > 1 ? items.map(({ text, ms }) => ({ text, time: tookWords(ms) })) : [],
    lookups: [],
    ...lookupsOf(items.flatMap(({ id }) => madeBy.get(id) ?? [])),
  }))
  if (timing.metadata)
    all.push({
      key: 'timing:generateMetadata',
      nodes: [],
      name: 'generateMetadata',
      ms: timing.metadata.ms,
      items: [],
      lookups: [],
      ...lookupsOf(timing.lookups.filter(({ by }) => by === null)),
    })
  all.sort(slowestFirst)
  const most = Math.max(0, ...all.map(({ ms }) => ms ?? 0))
  return {
    total: tookWords(report.ms),
    rows: all.map(({ ms, ...row }) => ({
      ...row,
      time: tookWords(ms),
      bar: barOf(ms, most),
    })),
    overlaps: all.reduce((sum, { ms }) => sum + (ms ?? 0), 0) > report.ms,
  }
}

/** Whether what is selected in the tree is this row's: one of its lists, or one of a list. */
export const isSelected = (row, state) =>
  byKey(state.tree, state.selectedKey).some(
    (node, index, path) =>
      row.nodes.includes(node.key) && path.slice(index + 1).every(({ item }) => item),
  )
