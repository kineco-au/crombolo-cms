/**
 * Story 697: where a workspace's approvals stand, as its people see it: each workflow's stages
 * laid out as its graph, with each stage's words, and its items by stage. Pure.
 */
import { SENT_BACK_LABEL, whenWords } from './workspace-request-model.js'

export const STAGE_BOX = { width: 200, height: 62, columnGap: 100, rowGap: 36 }

/** Each part's state as its section's tag says it. */
const TAGS = {
  waiting: { says: 'Waiting', color: 'warning' },
  approved: { says: 'Approved', color: 'positive' },
  scheduled: { says: 'Approved', color: 'positive' },
  skipped: { says: 'Skipped', color: 'default' },
  'sent-back': { says: SENT_BACK_LABEL, color: 'danger' },
  'not-approved': { says: 'Not approved', color: 'danger' },
}

const CELLS = {
  accepted: '✓ Accepted',
  rejected: '✕ Rejected',
  passed: '✓ Passed',
  'not-yet': 'Not yet',
  'to-come': '–',
}

/** "Legal", "Legal and Brand", "Legal, Brand and Media". */
const andList = (names) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/**
 * A time as a cell says it: the time alone today, else the day too.
 *
 * @param {string} iso
 * @param {Date} [now]
 * @param {string} [timeZone]
 */
export function shortWhen(iso, now = new Date(), timeZone = undefined) {
  const said = whenWords(iso, now, timeZone)
  return said.startsWith('today ') ? said.slice('today '.length) : said
}

/**
 * What a stage's box says under its name.
 *
 * @param {any} stage
 * @param {Map<string, string>} names the stages' names by alias
 * @param {Date} [now]
 * @param {string} [timeZone]
 */
export function stageLine(stage, names, now = new Date(), timeZone = undefined) {
  if (stage.state === 'approved') {
    const last = stage.approvedBy.at(-1)
    return last
      ? `✓ ${andList(stage.approvedBy.map((a) => a.name))}, ${shortWhen(last.at, now, timeZone)}`
      : '✓'
  }
  if (stage.state === 'waiting') return `Now · ${stage.approvals} of ${stage.needed} approved`
  if (stage.state === 'sent-back')
    return stage.sentBack
      ? `${SENT_BACK_LABEL} · ${stage.sentBack.name}, ${shortWhen(stage.sentBack.at, now, timeZone)}`
      : SENT_BACK_LABEL
  return stage.after.length > 0
    ? `Waits for ${andList(stage.after.map((a) => names.get(a) ?? a))}`
    : ''
}

/**
 * Where each stage's box goes, each column centred on the tallest, and the arrows between them,
 * each coloured by whether the stage it leaves has approved.
 *
 * @param {any[]} stages in the graph's order, each with its column
 */
export function stageLayout(stages) {
  const { width, height, columnGap, rowGap } = STAGE_BOX
  const columns = new Map()
  for (const stage of stages)
    columns.set(stage.column, [...(columns.get(stage.column) ?? []), stage])
  const tall = (n) => n * height + (n - 1) * rowGap
  const graphHeight = Math.max(0, ...[...columns.values()].map((c) => tall(c.length)))
  const at = new Map()
  for (const [column, held] of columns) {
    const top = (graphHeight - tall(held.length)) / 2
    held.forEach((stage, row) => {
      at.set(stage.alias, { x: column * (width + columnGap), y: top + row * (height + rowGap) })
    })
  }
  const graphWidth = Math.max(0, ...[...at.values()].map((p) => p.x + width))
  const arrows = []
  for (const stage of stages) {
    const from = at.get(stage.alias)
    for (const next of stage.next) {
      const to = at.get(next)
      if (!from || !to) continue
      const x1 = from.x + width
      const y1 = from.y + height / 2
      const x2 = to.x
      const y2 = to.y + height / 2
      const mid = (x1 + x2) / 2
      arrows.push({
        from: stage.alias,
        to: next,
        approved: stage.state === 'approved',
        path: `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2 - 8} ${y2}`,
        head: `M${x2 - 9} ${y2 - 5} L${x2} ${y2} L${x2 - 9} ${y2 + 5}`,
      })
    }
  }
  return {
    width: graphWidth,
    height: graphHeight,
    boxes: stages.map((stage) => ({ ...stage, ...at.get(stage.alias) })),
    arrows,
  }
}

/** The places above an item, as a line. */
const whereOf = (item) => (item.where ?? []).join(' › ')

/**
 * Each covering workflow's section: its tag, its graph, and its items by stage, with each
 * rejection's note; then what no workflow covers.
 *
 * @param {any} standing the request's `standing`
 * @param {Date} [now]
 * @param {string} [timeZone]
 */
export function standingModel(standing, now = new Date(), timeZone = undefined) {
  const sections = (standing?.workflows ?? []).map((flow) => {
    const names = new Map(flow.stages.map((s) => [s.alias, s.name]))
    const tag = TAGS[flow.state] ?? { says: '', color: 'default' }
    const waiting = flow.stages.filter((s) => s.state === 'waiting').map((s) => s.name)
    const graph = stageLayout(flow.stages)
    return {
      key: flow.key,
      name: flow.workflow.name,
      tag: {
        says:
          flow.state === 'waiting' && waiting.length > 0
            ? `Waiting at ${andList(waiting)}`
            : tag.says,
        color: tag.color,
      },
      graph: {
        ...graph,
        boxes: graph.boxes.map((box) => ({ ...box, line: stageLine(box, names, now, timeZone) })),
      },
      columns: flow.stages.map((s) => s.name),
      rows: flow.items.map((item) => ({
        kind: item.kind,
        key: item.key,
        name: item.name,
        where: whereOf(item),
        cells: item.cells.map((cell) => ({
          says: cell.says,
          words: CELLS[cell.says] ?? '',
          by: cell.by
            ? [cell.by.name, cell.at ? shortWhen(cell.at, now, timeZone) : '']
                .filter(Boolean)
                .join(', ')
            : '',
        })),
        rejections: item.cells
          .filter((cell) => cell.says === 'rejected' && cell.by)
          .map((cell) => (cell.note ? `${cell.by.name}: “${cell.note}”` : cell.by.name)),
      })),
    }
  })
  const uncovered = (standing?.uncovered ?? []).map((item) => ({
    kind: item.kind,
    key: item.key,
    name: item.name,
    where: whereOf(item),
  }))
  return { sections, uncovered }
}
