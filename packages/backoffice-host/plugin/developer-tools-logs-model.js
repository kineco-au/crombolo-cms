/**
 * What the developer tools' Logs lists (story 803), from the page's lines and its posts'
 * (`ReportLogs`, `developer-logs.ts`). Pure.
 */
import { clockOf, saidText } from './developer-tools-activity-model.js'
import { byDrawing } from './developer-tools-model.js'

/** As `LINES_KEPT` in `developer-logs.ts`. */
const LINES_KEPT = 200

export const LEVELS = { info: 'Info', warning: 'Warning', error: 'Error' }

export const FILTERS = [
  { level: undefined, label: 'All' },
  { level: 'warning', label: 'Warnings' },
  { level: 'error', label: 'Errors' },
]

const isInformation = ({ from, level }) => from === 'crombolo' && level === 'info'

/** `14:01:58.377`, by this browser's clock. */
export const momentOf = (at) =>
  `${clockOf(at)}.${String(new Date(at).getMilliseconds()).padStart(3, '0')}`

/** What wrote a line: a component to select, a post to open, or a name alone. */
function writerOf({ from, drawing, middleware }, post, tree) {
  if (post) {
    const said = `${post.name}, posted ${clockOf(post.at)}`
    return { name: from === 'crombolo' ? `Crombolo, ${said}` : said, post: post.id }
  }
  if (from === 'crombolo') return { name: 'Crombolo' }
  const node = drawing === undefined ? undefined : byDrawing(tree, drawing).at(-1)
  if (node) return { name: node.component.name, key: node.key }
  return middleware ? { name: middleware } : {}
}

/**
 * The lines to show, newest first, with how many there are of how many there were.
 * `any` is whether anything was logged at all, shown or not.
 */
export function logsOf({ report, posts, tree }, { level, everything }) {
  const sources = [
    { id: report.id, logs: report.logs },
    ...posts.map((post) => ({ id: post.id, logs: post.logs, post })),
  ].filter(({ logs }) => logs)
  const all = sources
    .flatMap(({ id, logs, post }) =>
      logs.lines.map((line) => ({ id: `${id}/${line.n}`, line, post })),
    )
    .sort((a, b) => Date.parse(b.line.at) - Date.parse(a.line.at) || b.line.n - a.line.n)
  const newest = (is) => all.filter(({ line }) => is(line)).slice(0, LINES_KEPT)
  const site = newest((line) => !isInformation(line))
  const information = everything ? newest(isInformation) : []
  const kept = new Set([...site, ...information])
  const sum = (kind) => sources.reduce((total, { logs }) => total + logs[kind], 0)
  return {
    any: all.length > 0,
    kept: kept.size,
    of: sum('site') + (everything ? sum('information') : 0),
    lines: all
      .filter((one) => kept.has(one) && (level === undefined || one.line.level === level))
      .map(({ id, line, post }) => ({
        id,
        level: line.level,
        text: saidText(line.text),
        withheld: line.text?.$ === 'withheld',
        at: momentOf(line.at),
        by: writerOf(line, post, tree),
      })),
  }
}
