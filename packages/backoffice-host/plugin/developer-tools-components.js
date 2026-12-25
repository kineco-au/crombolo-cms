/**
 * The developer tools' Components (story 800): the tree of what drew the page, picking one from
 * the page, and what the selected one is.
 */
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { detailsOf, isWithheld, threwWords, timeWords, valueText } from './developer-tools-model.js'

export const picker = html`<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 2.5l9 4.5-4 1.2L6.8 12z" /><path d="M9 9.5l3.5 3.5" /></svg>`

/** The row an arrow key goes to, or what it opens or closes. */
function onKey(event, state) {
  const { rows } = state
  const at = rows.findIndex(({ node }) => node.key === state.selectedKey)
  const row = rows[at]
  const go = (index) => rows[index] && state.select(rows[index].node.key)
  const does = {
    ArrowDown: () => go(at + 1),
    ArrowUp: () => go(at < 0 ? rows.length - 1 : at - 1),
    Home: () => go(0),
    End: () => go(rows.length - 1),
    ArrowRight: () => {
      if (!row?.node.children.length) return
      if (row.open) go(at + 1)
      else state.toggle(row.node.key)
    },
    ArrowLeft: () => {
      if (row?.open) state.toggle(row.node.key)
      else if (row?.parent) state.select(row.parent)
    },
  }[event.key]
  if (!does) return
  event.preventDefault()
  const tree = event.currentTarget
  does()
  tree.querySelector('[tabindex="0"]')?.focus()
}

const treeRow = ({ node, depth, open }, state, first) => {
  const selected = node.key === state.selectedKey
  const holds = node.children.length > 0
  const threw = !node.repeated && node.drawings[0].threw !== undefined
  const { workspace } = state.report
  return html`<div
    class="tr ${selected ? 'sel' : ''}"
    role="treeitem"
    aria-level=${depth + 1}
    aria-selected=${selected ? 'true' : 'false'}
    aria-expanded=${holds ? String(open) : nothing}
    tabindex=${selected || first ? '0' : '-1'}
    style="padding-left: ${8 + depth * 18}px"
    @click=${() => state.select(node.key)}
    @pointerenter=${() => state.point(node.key)}
  >
    <span class="what"
      ><span
        class="twist"
        aria-hidden="true"
        @click=${(event) => {
          if (!holds) return
          event.stopPropagation()
          state.toggle(node.key)
        }}
        >${holds ? (open ? '▾' : '▸') : ''}</span
      ><strong>${node.name}</strong>${node.kind ? html`<span class="k">${node.kind}</span>` : nothing}${
        threw ? html`<span class="tag">Threw</span>` : nothing
      }${
        node.component.changed && workspace && !node.item
          ? html`<span class="k changed">Changed in ${workspace.name}</span>`
          : nothing
      }</span
    ><span class="mut ms">${timeWords(node.ms)}</span>
  </div>`
}

/** A link to a file's editor, or nothing for one with none. */
export const openLink = (href) =>
  href
    ? html`<a href=${new URL(href, document.baseURI).href} target="_blank" rel="opener">Open</a>`
    : nothing

function details(state) {
  const node = state.selected
  if (!node) return nothing
  const { title, file, href, drew, time, props } = detailsOf(node, state.report)
  return html`<div class="details">
    <h3 class="sec">${title}</h3>
    ${
      file || drew || time
        ? html`<div class="box">
          <dl class="kv">
            ${
              file
                ? html`<dt>File</dt>
                  <dd>
                    <span class="mono">${file}</span> ${openLink(href)}
                  </dd>`
                : nothing
            }
            ${drew ? html`<dt>Drew</dt><dd>${drew}</dd>` : nothing}
            ${time ? html`<dt>Time</dt><dd>${time}</dd>` : nothing}
          </dl>
        </div>`
        : nothing
    }
    ${
      props.length > 0
        ? html`<h3 class="sec">Props</h3>
          <div class="box">
            <dl class="kv">
              ${props.map(
                ([name, value]) => html`<dt><span class="mono">${name}</span></dt>
                  <dd><span class=${isWithheld(value) ? 'mut' : 'mono'}>${valueText(value)}</span></dd>`,
              )}
            </dl>
          </div>`
        : nothing
    }
  </div>`
}

function render(state) {
  const { rows, mode } = state
  const chosen = rows.some(({ node }) => node.key === state.selectedKey)
  return html`
    <div class="left">
      <div class="row">
        <button
          type="button"
          class="fb ${mode === 'pick' ? 'on' : ''}"
          aria-pressed=${String(mode === 'pick')}
          @click=${() => state.turn('pick')}
        >
          ${picker}Pick from page
        </button>
        <button
          type="button"
          class="fb ${mode === 'hover' ? 'on' : ''}"
          role="switch"
          aria-checked=${String(mode === 'hover')}
          @click=${() => state.turn('hover')}
        >
          <span class="sw"><i></i></span>Select on hover
        </button>
      </div>
      ${
        rows.length > 0
          ? html`<div
            class="box tree"
            role="tree"
            aria-label="Components"
            @keydown=${(event) => onKey(event, state)}
            @pointerleave=${() => state.point(undefined)}
          >
            ${rows.map((row, index) => treeRow(row, state, !chosen && index === 0))}
          </div>`
          : nothing
      }
      ${threwWords(state.report).map((said) => html`<div class="threw">${said}</div>`)}
    </div>
    ${details(state)}
  `
}

export const componentsTool = { id: 'components', label: 'Components', render }
