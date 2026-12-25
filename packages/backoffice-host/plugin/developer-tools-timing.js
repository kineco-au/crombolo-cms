/**
 * The developer tools' Timing (story 804): what the page's time went on, by component, and the
 * lookups each made.
 */
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { isSelected, timingOf } from './developer-tools-timing-model.js'

const list = (lines) =>
  lines.length > 0
    ? html`<ul>
        ${lines.map(
          ({ text, time }) =>
            html`<li><span class="mono">${text}</span><span class="time">${time}</span></li>`,
        )}
      </ul>`
    : nothing

/** Opens or closes a row, and selects its component as it opens. */
function press(row, state, open, holds) {
  if (!open && row.nodes.length > 0 && !isSelected(row, state)) state.select(row.nodes[0])
  if (holds) state.open(row.key, !open)
}

function part(row, state) {
  const holds = row.lookups.length + row.items.length > 0
  const open = holds && state.opened.get(row.key) === true
  return html`<div
    class="part ${isSelected(row, state) ? 'sel' : ''}"
    role="listitem"
    @pointerenter=${() => state.point(row.nodes[0])}
  >
    <button
      type="button"
      aria-expanded=${holds ? String(open) : nothing}
      @click=${() => press(row, state, open, holds)}
    >
      <span
        >${holds ? html`<span class="mut" aria-hidden="true">${open ? '▾' : '▸'}</span> ` : nothing}<strong
          >${row.name}</strong
        ></span
      ><span><span class="bar" style="width: ${row.bar}%"></span></span
      ><span class="time">${row.time}</span>
    </button>
    ${row.summary ? html`<div class="mut sum">${row.summary}</div>` : nothing}
    ${open ? html`${list(row.lookups)}${list(row.items)}` : nothing}
  </div>`
}

function render(state) {
  const timing = timingOf(state.report)
  if (!timing) return nothing
  return html`<div class="left">
    <div><strong class="total">${timing.total}</strong> <span class="mut">to draw ${state.report.page.name}</span></div>
    ${
      timing.rows.length > 0
        ? html`<div
            class="box tm"
            role="list"
            aria-label="Timing"
            @pointerleave=${() => state.point(undefined)}
          >
            ${timing.rows.map((row) => part(row, state))}
          </div>`
        : nothing
    }
    ${
      timing.overlaps
        ? html`<p class="mut src">Parts drawn at the same time overlap, so these add up to more than the total.</p>`
        : nothing
    }
  </div>`
}

export const timingTool = { id: 'timing', label: 'Timing', render }
