/**
 * What the developer tools' Problems shows (story 806), from a page's report: what is wrong with its
 * code, each by the component it is about. Pure.
 */
import { byDrawing, fileHref, threwWords } from './developer-tools-model.js'

/** The words of a compiler's message, what it quotes apart. */
const quoted = (message) =>
  message
    .split(/'([^']+)'/)
    .map((text, index) => ({ text, code: index % 2 === 1 }))
    .filter(({ text }) => text !== '')

/** The component a drawing is of: a list's, rather than one of its repeats. */
function componentAt(tree, id) {
  const path = byDrawing(tree, id)
  const node = path.at(-1)
  return node?.item ? path.at(-2) : node
}

const writer = (node) => node && { name: node.component.name, href: fileHref(node.component.file) }

function rowOf(one, tree, report) {
  const node = componentAt(tree, one.by)
  const row = { key: node?.key, by: writer(node) }
  if (one.kind === 'type')
    return { ...row, said: quoted(one.message), at: `${one.file}:${one.line}` }
  if (one.kind === 'gap')
    return {
      ...row,
      said: [{ text: one.reason }],
      ...(one.was ? { of: `Was: ${one.was}` } : {}),
    }
  if (one.kind === 'dictionary') return { ...row, said: [{ text: one.key, code: true }] }
  const { name } = report.page
  return {
    ...row,
    said: [{ text: `${one.typeName ?? one.type ?? 'A block'} has no component` }],
    of: one.of === 'block' ? `A block on ${name}` : name,
    by: writer(node && componentAt(tree, node.drawings[0].by)),
  }
}

/** What stands under the lists: that types are still being checked, or were not. */
function typesNote({ state }, none) {
  if (state === 'checking') return 'Checking types…'
  // Outside development they never are, and a list there says what it has.
  return state === 'unchecked' || (state === 'off' && none) ? 'Types were not checked.' : undefined
}

/** `{ threw, parts: [{ title, rows }], none, note }`; a row's `key` is the entry of the tree it is about. */
export function problemsOf(report, tree) {
  const { list = [], types = { state: 'unchecked' } } = report.problems ?? {}
  const threw = threwWords(report)
  const rows = (...kinds) =>
    list.filter(({ kind }) => kinds.includes(kind)).map((one) => rowOf(one, tree, report))
  const words = list.find(({ kind }) => kind === 'dictionary')
  const language = words?.name ?? words?.culture
  const none = list.length === 0 && threw.length === 0
  return {
    threw,
    parts: [
      { title: 'Type errors', rows: rows('type') },
      { title: 'Missing components', rows: rows('missing', 'gap') },
      { title: language ? `No words in ${language}` : 'No words', rows: rows('dictionary') },
    ].filter((part) => part.rows.length > 0),
    none,
    note: typesNote(types, none),
  }
}

export const problemCount = (report) =>
  threwWords(report).length + (report.problems?.list.length ?? 0)
