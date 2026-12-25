/**
 * What the developer tools' panel shows (story 800), from a page's report: the tree of what drew
 * it, what a component's details say, and where the panel is kept. Pure.
 */
import { codeHref } from './actions-model.js'

// ------------------------------------------------------------------ where the panel is

export const PLACES = [
  { place: 'side', label: 'At the side' },
  { place: 'bottom', label: 'At the bottom' },
  { place: 'window', label: 'In its own window' },
]

const KEPT = 'crombolo.developerTools'
const DEFAULTS = { place: 'side', side: 600, bottom: 360, width: 640, height: 800, hover: false }
const LEAST = { side: 320, bottom: 160 }
/** The page is never left less than this. */
const PAGE_LEAST = 240
const STEP = 16

/** The panel's place, its sizes, *Select on hover* and *Show everything*, as this browser keeps them. */
export function storedPanel(storage = globalThis.localStorage) {
  let kept = {}
  try {
    kept = JSON.parse(storage?.getItem(KEPT) ?? '{}') ?? {}
  } catch {}
  const size = (name) => (Number(kept[name]) > 0 ? Number(kept[name]) : DEFAULTS[name])
  return {
    place: PLACES.some(({ place }) => place === kept.place) ? kept.place : DEFAULTS.place,
    side: size('side'),
    bottom: size('bottom'),
    width: size('width'),
    height: size('height'),
    hover: kept.hover === true,
    everything: kept.everything === true,
  }
}

export function storePanel(panel, storage = globalThis.localStorage) {
  try {
    storage?.setItem(KEPT, JSON.stringify(panel))
  } catch {
    // Blocked storage: the panel opens as it first did.
  }
}

/** The least and most a panel at `place` may take of `room`, the window's width or height. */
export const limitsOf = (place, room) => ({
  min: LEAST[place],
  max: Math.max(LEAST[place], Math.floor(room - PAGE_LEAST)),
})

export function clampSize(place, size, room) {
  const { min, max } = limitsOf(place, room)
  return Math.round(Math.min(max, Math.max(min, size)))
}

/** The size a key on the panel's edge makes it; undefined for a key it ignores. */
export function sizeForKey(place, key, size, room) {
  const { min, max } = limitsOf(place, room)
  const [more, less] = place === 'side' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
  if (key === more) return clampSize(place, size + STEP, room)
  if (key === less) return clampSize(place, size - STEP, room)
  if (key === 'Home') return min
  if (key === 'End') return max
  return undefined
}

// ------------------------------------------------------------------ the tree

const isNote = (value) => typeof value?.$ === 'string'

/** What one of a list's drawings is called: its page's name, or a title it was given. */
export function drawingName(component, drawing, index) {
  if (drawing.of?.name) return drawing.of.name
  for (const name of ['title', 'name', 'heading', 'label']) {
    const given = drawing.props[name]
    if (typeof given === 'string' && given.trim()) return given
  }
  const item = Object.values(drawing.props).find((value) => isNote(value) && value.name)
  return item && ['page', 'block', 'media'].includes(item.$)
    ? item.name
    : `${component.name} ${index + 1}`
}

/** What a kind is called beside a component; a plain one has no word. */
const KIND_WORDS = { component: undefined, part: 'deferred' }
const kindWord = (kind) => (kind in KIND_WORDS ? KIND_WORDS[kind] : kind)

function timeOf(component, drawings) {
  if (component.kind === 'island' || drawings.some(({ threw }) => threw !== undefined))
    return undefined
  const times = drawings.flatMap(({ ms }) => (ms === null ? [] : [ms]))
  return times.length > 0 ? times.reduce((sum, ms) => sum + ms, 0) : undefined
}

/**
 * The components drawn in one drawing, or at the page's root with none. A node's `key` is its place
 * by name, so it is the same in the next report of the page where the component is still there.
 */
function nodesIn(components, within, at) {
  const had = new Map()
  return components.flatMap((component) => {
    const drawings =
      within === undefined
        ? component.drawings
        : component.drawings.filter((drawing) => drawing.within === within)
    if (drawings.length === 0) return []
    const called = `${component.name}@${component.file ?? component.extension ?? ''}`
    had.set(called, (had.get(called) ?? 0) + 1)
    const key = `${at}/${called}#${had.get(called)}`
    const labels = drawings.map((_, index) =>
      drawings.length > 1 ? `${component.name} ${index + 1}` : component.name,
    )
    const node = (own, more) => ({ component, ms: timeOf(component, own), drawings: own, ...more })
    if (drawings.length === 1)
      return [
        node(drawings, {
          key,
          labels,
          name: component.name,
          kind: kindWord(component.kind),
          children: nodesIn(component.children, drawings[0].id, key),
        }),
      ]
    return [
      node(drawings, {
        key,
        labels,
        name: `${component.name} × ${drawings.length}`,
        kind: kindWord(component.kind),
        repeated: true,
        children: drawings.map((drawing, index) =>
          node([drawing], {
            key: `${key}[${index}]`,
            labels: [labels[index]],
            name: drawingName(component, drawing, index),
            item: true,
            children: nodesIn(component.children, drawing.id, `${key}[${index}]`),
          }),
        ),
      }),
    ]
  })
}

export const treeOf = (report) => nodesIn(report.components ?? [], undefined, '')

const plain = ({ component }) => component.kind === 'component'
const holdsMore = (node) => node.children.some((child) => !plain(child) || holdsMore(child))

/** Whether a node starts open: a list, or a component that holds only plain ones, does not. */
const startsOpen = (node) => !node.repeated && !node.item && (!plain(node) || holdsMore(node))

/** Whether a node is open, `opened` having what the person opened or closed by its key. */
export const isOpen = (node, opened) =>
  node.children.length > 0 && (opened.get(node.key) ?? startsOpen(node))

/** The rows shown, each a node with its depth and its parent's key. */
export const rowsOf = (nodes, opened, depth = 0, parent = undefined) =>
  nodes.flatMap((node) => {
    const open = isOpen(node, opened)
    return [
      { node, depth, parent, open },
      ...(open ? rowsOf(node.children, opened, depth + 1, node.key) : []),
    ]
  })

/** The nodes from the root down to the first that `is` takes, the most particular one. */
export function pathTo(nodes, is) {
  for (const node of nodes) {
    const below = pathTo(node.children, is)
    if (below.length > 0) return [node, ...below]
    if (is(node)) return [node]
  }
  return []
}

export const byKey = (nodes, key) => pathTo(nodes, (node) => node.key === key)
/** By a drawing's number: one of a list, rather than the list. */
export const byDrawing = (nodes, id) =>
  pathTo(nodes, ({ drawings }) => drawings.length === 1 && drawings[0].id === id)

/** The key to select in a new report's tree for `key` in the last; undefined where it is gone. */
export function keptKey(nodes, key) {
  if (key === undefined) return undefined
  if (byKey(nodes, key).length > 0) return key
  const list = key.replace(/\[\d+\]$/, '')
  return list !== key && byKey(nodes, list).length > 0 ? list : undefined
}

/** What the page outlines for a node: each drawing with a place on it, and what it is called. */
export const outlinesOf = (node) =>
  node.drawings.flatMap(({ id, placed }, index) =>
    placed ? [{ id, label: node.labels[index] }] : [],
  )

// ------------------------------------------------------------------ words

export const timeWords = (ms) => (ms === undefined ? '' : `${Math.round(ms)} ms`)

/** What the type of a page or block is called. */
export const typeOf = (of) => of.typeName ?? of.type

function drewWords(node, report) {
  if (node.drawings.every(({ empty, threw }) => empty && threw === undefined)) return 'Nothing'
  const of = node.drawings[0].of
  if (!of) return undefined
  if (of.kind === 'block') return `${typeOf(of) ?? 'A block'}, a block on ${report.page.name}`
  return [of.name, typeOf(of)].filter(Boolean).join(' · ')
}

/** Where a component's file opens in the back office; undefined for one it has no editor for. */
export const fileHref = (file) =>
  file?.startsWith('components/') ? codeHref(file.slice('components/'.length)) : undefined

/** What the panel says of a node. */
export function detailsOf(node, report) {
  const { component, drawings } = node
  const drew = drewWords(node, report)
  const time = drew === 'Nothing' ? '' : timeWords(node.ms)
  return {
    title: component.name,
    file: component.file ?? undefined,
    href: fileHref(component.file),
    drew,
    time: time && drawings.length > 1 ? `${time} for ${drawings.length}` : time || undefined,
    // What it holds as children is beneath it in the tree.
    props: Object.entries(drawings[0].props).filter(([name]) => name !== 'children'),
  }
}

/** What threw, a sentence for each. */
export function threwWords(report) {
  const said = (components) =>
    components.flatMap((component) => [
      ...component.drawings.flatMap(({ threw }) =>
        threw === undefined ? [] : [`${component.name} threw: ${threw}`],
      ),
      ...said(component.children),
    ])
  const all = said(report.components)
  return all.length === 0 && report.error ? [report.error.message] : all
}

const NAME = /^[\w$-]+$/

export const isWithheld = (value) => value?.$ === 'withheld'

/** A value of the report on one line, as it is written in code (`ReportValue`, `developer-report.ts`). */
export function valueText(value) {
  if (typeof value === 'string') return JSON.stringify(value)
  if (value === null || typeof value !== 'object') return String(value)
  if (Array.isArray(value)) return `[${value.map(valueText).join(', ')}]`
  if (!isNote(value)) {
    const parts = Object.entries(value).map(([name, one]) => {
      if (name === '$more') return valueText(one)
      const own = name.replace(/^\$/, '')
      return `${NAME.test(own) ? own : JSON.stringify(own)}: ${valueText(one)}`
    })
    return parts.length > 0 ? `{ ${parts.join(', ')} }` : '{}'
  }
  switch (value.$) {
    case 'withheld':
      return 'Withheld'
    case 'text':
      return `${JSON.stringify(value.start)}… (${value.length} characters)`
    case 'date':
      return value.date
    case 'number':
      return value.text
    case 'more':
      return `…${value.count} more`
    case 'blocks':
      return `${value.count} ${value.count === 1 ? 'block' : 'blocks'}`
    case 'page':
    case 'block':
    case 'media':
      if (value.url) return value.url
      return `(${value.$}${value.name ? ` ${JSON.stringify(value.name)}` : value.type ? ` ${value.type}` : ''})`
    case 'function':
    case 'object':
      return `(${value.$}${value.name ? ` ${value.name}` : ''})`
    default:
      return `(${value.$})`
  }
}
