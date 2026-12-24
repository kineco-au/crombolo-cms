/**
 * A workflow's stages drawn as boxes and arrows (story 028): read-only on a
 * page's Workflow tab, and the canvas the designer edits. The graph rules here
 * mirror `@crombolo/core`'s, which the server applies again on save.
 */
import { nothing, svg } from '@umbraco-cms/backoffice/external/lit'

export const BOX = { width: 160, height: 56 }

/** Every stage reachable from `alias`. */
export function descendants(stages, alias) {
  const byAlias = new Map(stages.map((s) => [s.alias, s]))
  const found = new Set()
  const visit = (at) => {
    for (const next of byAlias.get(at)?.next ?? []) {
      if (found.has(next)) continue
      found.add(next)
      visit(next)
    }
  }
  visit(alias)
  return found
}

/** Every stage `alias` can be reached from: where it may send back to. */
export function ancestors(stages, alias) {
  const found = new Set()
  const visit = (at) => {
    for (const parent of stages.filter((s) => s.next.includes(at))) {
      if (found.has(parent.alias)) continue
      found.add(parent.alias)
      visit(parent.alias)
    }
  }
  visit(alias)
  return found
}

export const wouldLoop = (stages, from, to) => from === to || descendants(stages, to).has(from)

/** A position for every stage: its own, or one laid out by depth. */
export function layout(stages) {
  const depth = new Map()
  const starts = stages.filter((s) => !stages.some((o) => o.next.includes(s.alias)))
  const walk = (stage, d) => {
    if ((depth.get(stage.alias) ?? -1) >= d) return
    depth.set(stage.alias, d)
    for (const next of stage.next) {
      const child = stages.find((s) => s.alias === next)
      if (child) walk(child, d + 1)
    }
  }
  for (const start of starts) walk(start, 0)
  const rows = new Map()
  return new Map(
    stages.map((stage) => {
      if (stage.position) return [stage.alias, stage.position]
      const d = depth.get(stage.alias) ?? 0
      const row = rows.get(d) ?? 0
      rows.set(d, row + 1)
      return [stage.alias, { x: d * (BOX.width + 80), y: row * (BOX.height + 40) }]
    }),
  )
}

const STATE_FILL = {
  approved: 'var(--uui-color-positive-standalone, #2bc37c)',
  waiting: 'var(--uui-color-warning-standalone, #f0ac00)',
  discarded: 'var(--uui-color-disabled, #ccc)',
}

/**
 * Story 229: the groups a stage names that are not groups here, by alias: a stage from the
 * site's files, or one whose group was deleted after it was made.
 *
 * @param {{ approvers: string[] }} stage
 * @param {Array<{ alias: string }>} groups the groups that are here
 */
export const missingGroups = (stage, groups) =>
  stage.approvers.filter((alias) => !groups.some((g) => g.alias === alias))

/** Story 687: where the flow starts and ends, beside the stages: "Sent" and "Merged". */
export const END = { width: 76, height: 32, gap: 48 }

/** Story 687: where *Sent* and *Merged* go, and the stages each is joined to. Pure. */
export function flowEnds(stages, positions) {
  const at = (alias) => positions.get(alias) ?? { x: 0, y: 0 }
  const firsts = stages.filter((s) => !stages.some((o) => o.next.includes(s.alias)))
  const lasts = stages.filter((s) => s.next.length === 0)
  const middle = (list) =>
    list.length === 0
      ? 0
      : list.reduce((sum, s) => sum + at(s.alias).y + BOX.height / 2, 0) / list.length
  const right = Math.max(0, ...stages.map((s) => at(s.alias).x + BOX.width))
  return {
    sent: { x: -(END.width + END.gap), y: middle(firsts) - END.height / 2 },
    merged: { x: right + END.gap, y: middle(lasts) - END.height / 2 },
    firsts: firsts.map((s) => s.alias),
    lasts: lasts.map((s) => s.alias),
  }
}

/**
 * The arrows and boxes as SVG. `states` colours each stage by where a request
 * stands; `selected` outlines one; the callbacks make it a canvas; `ends` draws the
 * flow from *Sent* to the first stages and from the last to *Merged* (story 687).
 */
export function drawGraph(stages, options = {}) {
  const positions = layout(stages)
  const at = (alias) => positions.get(alias) ?? { x: 0, y: 0 }
  const nameOf = (alias) => stages.find((s) => s.alias === alias)?.name || alias
  const curve = (x1, y1, x2, y2) => {
    const mid = (x1 + x2) / 2
    return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2 - 6} ${y2}`
  }
  const arrows = stages.flatMap((stage) =>
    stage.next.map((next) => {
      const a = at(stage.alias)
      const b = at(next)
      const removable = Boolean(options.onArrow)
      return svg`<path
        class="arrow"
        d=${curve(a.x + BOX.width, a.y + BOX.height / 2, b.x, b.y + BOX.height / 2)}
        marker-end="url(#crombolo-arrowhead)"
        tabindex=${removable ? '0' : nothing}
        role=${removable ? 'button' : nothing}
        aria-label=${removable ? `Remove the arrow from ${nameOf(stage.alias)} to ${nameOf(next)}` : nothing}
        @click=${(event) => options.onArrow?.(stage.alias, next, event)}
        @keydown=${(event) => {
          if (!removable || !['Enter', ' ', 'Delete', 'Backspace'].includes(event.key)) return
          event.preventDefault()
          options.onArrow(stage.alias, next, event)
        }}
      ><title>${stage.alias} → ${next}</title></path>`
    }),
  )
  const boxes = stages.map((stage) => {
    const p = at(stage.alias)
    const state = options.states?.[stage.alias]
    const missing = options.groups ? missingGroups(stage, options.groups) : []
    const chosen = Boolean(options.onStage)
    const detail =
      missing.length > 0 ? 'A group that is not here' : stage.approvers.join(', ') || 'no approvers'
    return svg`<g
      class="stage ${options.selected === stage.alias ? 'selected' : ''} ${missing.length > 0 ? 'missing' : ''}"
      transform="translate(${p.x}, ${p.y})"
      tabindex=${chosen ? '0' : nothing}
      role=${chosen ? 'button' : nothing}
      aria-pressed=${chosen ? String(options.selected === stage.alias) : nothing}
      aria-label=${chosen ? `${stage.name || stage.alias}: ${detail}` : nothing}
      @pointerdown=${(event) => options.onPointerDown?.(stage.alias, event)}
      @click=${(event) => options.onStage?.(stage.alias, event)}
      @keydown=${(event) => options.onStageKey?.(stage.alias, event)}
    >
      <rect width=${BOX.width} height=${BOX.height} rx="6" fill=${STATE_FILL[state] ?? 'var(--uui-color-surface, #fff)'}></rect>
      <text x="10" y="22" class="name">${stage.name || stage.alias}</text>
      <text x="10" y="42" class="detail">${detail}</text>
    </g>`
  })
  const ends = options.ends && stages.length > 0 ? flowEnds(stages, positions) : undefined
  const pill = (p, label) => svg`<g class="end" transform="translate(${p.x}, ${p.y})">
      <rect width=${END.width} height=${END.height} rx="6"></rect>
      <text x=${END.width / 2} y=${END.height / 2 + 4} text-anchor="middle">${label}</text>
    </g>`
  const flow = ends
    ? [
        ...ends.firsts.map((alias) => {
          const b = at(alias)
          return svg`<path class="flow" d=${curve(ends.sent.x + END.width, ends.sent.y + END.height / 2, b.x, b.y + BOX.height / 2)} marker-end="url(#crombolo-arrowhead)"></path>`
        }),
        ...ends.lasts.map((alias) => {
          const a = at(alias)
          return svg`<path class="flow" d=${curve(a.x + BOX.width, a.y + BOX.height / 2, ends.merged.x, ends.merged.y + END.height / 2)} marker-end="url(#crombolo-arrowhead)"></path>`
        }),
        pill(ends.sent, 'Sent'),
        pill(ends.merged, 'Published'),
      ]
    : []
  const shift = ends ? END.width + END.gap + 8 : 0
  const right = ends ? ends.merged.x + END.width : 0
  const width =
    Math.max(right, ...[...positions.values()].map((p) => p.x + BOX.width), 0) + 40 + shift
  const height = Math.max(...[...positions.values()].map((p) => p.y + BOX.height), 0) + 40
  return svg`<svg class="graph" width=${Math.max(width, 320)} height=${Math.max(height, 120)}>
    <defs>
      <marker id="crombolo-arrowhead" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
        <path d="M0,0 L8,4 L0,8 z" fill="currentColor"></path>
      </marker>
    </defs>
    <g transform="translate(${shift}, 0)">
      ${flow}
      ${arrows}
      ${boxes}
    </g>
  </svg>`
}

export const GRAPH_STYLES = `
  .graph { color: var(--uui-color-text, #1b264f); overflow: visible; }
  .graph .arrow { fill: none; stroke: currentColor; stroke-width: 1.5; cursor: pointer; }
  .graph .arrow:hover { stroke: var(--uui-color-danger, #d42054); }
  .graph .stage rect { stroke: var(--uui-color-border, #d8d7d9); stroke-width: 1; }
  .graph .stage.selected rect { stroke: var(--uui-color-interactive, #3544b1); stroke-width: 2; }
  .graph .stage.missing rect { stroke: var(--uui-color-danger, #d42054); stroke-width: 2; }
  .graph .stage { cursor: grab; }
  .graph .stage:focus { outline: none; }
  .graph .stage:focus-visible rect { stroke: var(--uui-color-focus, #3879ff); stroke-width: 3; }
  .graph .arrow:focus { outline: none; }
  .graph .arrow:focus-visible { stroke: var(--uui-color-focus, #3879ff); stroke-width: 3; }
  .graph .name { font-weight: 700; font-size: 13px; }
  .graph .detail { font-size: 11px; opacity: 0.8; }
  .graph .flow { fill: none; stroke: var(--uui-color-border-emphasis, #a1a1a1); stroke-width: 1.5; stroke-dasharray: 4 3; }
  .graph .end rect { fill: var(--uui-color-surface, #fff); stroke: var(--uui-color-border-emphasis, #a1a1a1); stroke-dasharray: 4 3; }
  .graph .end text { font-size: 12px; fill: var(--uui-color-text-alt, #515054); }
`
