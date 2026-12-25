/**
 * The developer tools' panel (story 800): at the side of the preview, at its bottom or in a window
 * of its own, with a tab for each tool. It is drawn as plain elements in a root of its own, so it
 * is the same in another window, where the back office's elements are not defined.
 *
 * A tool is `{ id, label, count?, render }`: `render(state)` answers its part, with the page's
 * report as `state.report` and the component selected as `state.selected`; `count(report)` a
 * number beside its name.
 */
import { html, nothing, render } from '@umbraco-cms/backoffice/external/lit'
import { activityTool } from './developer-tools-activity.js'
import { componentsTool } from './developer-tools-components.js'
import { dataTool } from './developer-tools-data.js'
import { headTool } from './developer-tools-head.js'
import { logsTool } from './developer-tools-logs.js'
import { clampSize, limitsOf, PLACES, sizeForKey, storePanel } from './developer-tools-model.js'
import { problemsTool } from './developer-tools-problems.js'
import { routeTool } from './developer-tools-route.js'
import { PANEL_STYLES } from './developer-tools-styles.js'
import { timingTool } from './developer-tools-timing.js'

/** The tools, in the order of their tabs. */
export const TOOLS = [
  componentsTool,
  dataTool,
  activityTool,
  logsTool,
  timingTool,
  routeTool,
  problemsTool,
  headTool,
]

const ICONS = {
  side: html`<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><path d="M10 2.5v11" /></svg>`,
  bottom: html`<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><path d="M1.5 9.5h13" /></svg>`,
  window: html`<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="1.5" y="4.5" width="9" height="9" rx="1.5" /><path d="M6 2.5h8.5V11" /></svg>`,
  close: html`<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>`,
}

export class DeveloperToolsPanel {
  #state
  #kept
  #preview
  #closed
  #reload
  #tool = TOOLS[0]
  /** Where it is now, which is not where it is kept where a browser refused the window. */
  #place = undefined
  #holder = undefined
  #root = undefined
  #popup = undefined
  /** The selected entry it last scrolled to. */
  #seen = undefined
  #sized = new ResizeObserver(() => this.#scale())

  /**
   * @param {{
   *   state: any, kept: any, preview: any, closed: () => void, reload: () => void,
   * }} options `kept` as `storedPanel` answers it; `preview` the preview's context
   */
  constructor({ state, kept, preview, closed, reload }) {
    this.#state = state
    state.showTool = (id) => {
      this.#tool = TOOLS.find((tool) => tool.id === id) ?? this.#tool
      this.draw()
      this.#root?.querySelector('[role="tab"][tabindex="0"]')?.focus()
    }
    this.#kept = kept
    this.#preview = preview
    this.#closed = closed
    this.#reload = reload
    window.addEventListener('resize', this.#fit)
    window.addEventListener('pagehide', this.#leave)
    const wrapper = preview.getIFrameWrapper()
    if (wrapper) this.#sized.observe(wrapper)
  }

  /** Opens it where it is kept, or as asked: at the side where the browser opens no window. */
  open(place = this.#kept.place) {
    this.#clear()
    this.#place = place === 'window' && !this.#openWindow() ? 'side' : place
    const doc = this.#popup?.document ?? document
    this.#holder = doc.createElement('div')
    this.#root = this.#holder.attachShadow({ mode: 'open' })
    doc.body.append(this.#holder)
    this.#fit()
    this.draw()
  }

  close() {
    this.#sized.disconnect()
    this.#clear()
    window.removeEventListener('resize', this.#fit)
    window.removeEventListener('pagehide', this.#leave)
  }

  #leave = () => this.#clear()

  #clear() {
    const popup = this.#popup
    this.#popup = undefined
    popup?.close()
    this.#holder?.remove()
    this.#holder = undefined
    this.#root = undefined
    this.#give('', '')
  }

  /** Room for the panel, beside the page or beneath it. */
  #give(right, bottom) {
    const { style } = this.#preview.getHostElement()
    style.paddingRight = right
    style.paddingBottom = bottom
    this.#scale()
  }

  /** The preview scales a chosen device to the whole window: the rest is done here. */
  #scale() {
    const wrapper = this.#preview.getIFrameWrapper()
    if (!wrapper) return
    const { offsetWidth: width, offsetHeight: height } = wrapper
    const { offsetWidth: across, offsetHeight: down } = document.body
    const by = (right, bottom) =>
      Math.min((across - right) / (width + 30), (down - bottom) / (height + 30), 1)
    const { paddingRight, paddingBottom } = this.#preview.getHostElement().style
    const taken = [Number.parseFloat(paddingRight) || 0, Number.parseFloat(paddingBottom) || 0]
    const whole = wrapper.className === 'fullsize' || taken.every((size) => size === 0)
    wrapper.style.scale = whole ? '' : String(by(...taken) / by(0, 0))
  }

  #openWindow() {
    const { width, height } = this.#kept
    const popup = window.open('', '_blank', `popup,width=${width},height=${height}`)
    if (!popup) return false
    this.#popup = popup
    const { document: doc } = popup
    doc.documentElement.lang = document.documentElement.lang
    doc.documentElement.className = document.documentElement.className
    // The back office's colours and type, in the theme it is in.
    for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
      const copy = doc.createElement('link')
      copy.rel = 'stylesheet'
      copy.href = link.href
      doc.head.append(copy)
    }
    doc.body.style.margin = '0'
    popup.addEventListener('resize', () => {
      if (this.#popup !== popup) return
      this.#kept.width = popup.innerWidth
      this.#kept.height = popup.innerHeight
      storePanel(this.#kept)
    })
    popup.addEventListener('pagehide', () => {
      // Closed, rather than only given its first document.
      setTimeout(() => {
        if (this.#popup === popup && popup.closed) this.#closed()
      }, 100)
    })
    return true
  }

  get #room() {
    return this.#place === 'side' ? window.innerWidth : window.innerHeight
  }

  /** Gives the page what the panel leaves. */
  #fit = () => {
    if (!this.#holder || this.#place === 'window') return
    const size = clampSize(this.#place, this.#kept[this.#place], this.#room)
    const side = this.#place === 'side'
    this.#give(side ? `${size}px` : '', side ? '' : `${size}px`)
    this.#holder.style.cssText = side
      ? `position:fixed;z-index:0;top:40px;right:0;bottom:0;width:${size}px`
      : `position:fixed;z-index:0;left:0;right:0;bottom:0;height:${size}px`
  }

  #resize(size) {
    this.#kept[this.#place] = clampSize(this.#place, size, this.#room)
    storePanel(this.#kept)
    this.#fit()
    this.draw()
  }

  #put(place) {
    if (place === this.#place) return
    this.#kept.place = place
    storePanel(this.#kept)
    this.open(place)
    this.#root.querySelector(`[data-place="${this.#place}"]`)?.focus()
  }

  #onEdgeKey = (event) => {
    const next = sizeForKey(this.#place, event.key, this.#kept[this.#place], this.#room)
    if (next === undefined) return
    event.preventDefault()
    this.#resize(next)
  }

  #onEdgeDown = (event) => {
    const edge = event.currentTarget
    edge.setPointerCapture(event.pointerId)
    const move = (e) =>
      this.#resize(
        this.#place === 'side' ? window.innerWidth - e.clientX : window.innerHeight - e.clientY,
      )
    const up = () => {
      edge.removeEventListener('pointermove', move)
      edge.removeEventListener('lostpointercapture', up)
    }
    edge.addEventListener('pointermove', move)
    edge.addEventListener('lostpointercapture', up)
  }

  #edge() {
    if (this.#place === 'window') return nothing
    const { min, max } = limitsOf(this.#place, this.#room)
    return html`<div
      class="edge"
      role="separator"
      tabindex="0"
      aria-label="Resize Developer tools"
      aria-orientation=${this.#place === 'side' ? 'vertical' : 'horizontal'}
      aria-valuenow=${clampSize(this.#place, this.#kept[this.#place], this.#room)}
      aria-valuemin=${min}
      aria-valuemax=${max}
      @keydown=${this.#onEdgeKey}
      @pointerdown=${this.#onEdgeDown}
    ></div>`
  }

  #onTabKey = (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const next = (TOOLS.indexOf(this.#tool) + step + TOOLS.length) % TOOLS.length
    this.#tool = TOOLS[next]
    this.draw()
    this.#root.querySelector('[role="tab"][tabindex="0"]')?.focus()
  }

  #tab(tool, report) {
    const on = tool === this.#tool
    const count = report && tool.count?.(report)
    return html`<button
      type="button"
      class="tab ${on ? 'on' : ''}"
      role="tab"
      id="tab-${tool.id}"
      aria-selected=${String(on)}
      aria-controls="tool"
      tabindex=${on ? '0' : '-1'}
      @click=${() => {
        this.#tool = tool
        this.draw()
      }}
    >
      ${tool.label}${count ? html`<span class="n">${count}</span>` : nothing}
    </button>`
  }

  #shown() {
    const state = this.#state
    if (state.missing)
      return html`<div class="left">
        <p>There is no such report.</p>
        <button type="button" class="fb" @click=${() => this.#reload()}>Reload</button>
      </div>`
    return state.report ? this.#tool.render(state) : nothing
  }

  /** Draws it as the state is now. */
  draw() {
    if (!this.#root) return
    const { report } = this.#state
    const doc = this.#holder.ownerDocument
    if (this.#popup)
      doc.title = report ? `Developer tools · ${report.page.name}` : 'Developer tools'
    const place = this.#place
    render(
      html`<style>${PANEL_STYLES}</style>
        <section class="pn ${place}" aria-label="Developer tools">
          ${this.#edge()}
          <div class="pt">
            <span>Developer tools</span>
            <span class="ics">
              ${PLACES.map(
                (one) => html`<button
                  type="button"
                  class="ic ${one.place === place ? 'on' : ''}"
                  data-place=${one.place}
                  aria-label=${one.label}
                  aria-pressed=${String(one.place === place)}
                  @click=${() => this.#put(one.place)}
                >
                  ${ICONS[one.place]}
                </button>`,
              )}
              <button type="button" class="ic" aria-label="Close" @click=${() => this.#closed()}>
                ${ICONS.close}
              </button>
            </span>
          </div>
          <div class="tabs" role="tablist" @keydown=${this.#onTabKey}>
            ${TOOLS.map((tool) => this.#tab(tool, report))}
          </div>
          <div class="pb" id="tool" role="tabpanel" aria-labelledby="tab-${this.#tool.id}">
            ${this.#shown()}
          </div>
        </section>`,
      this.#root,
      { creationScope: doc },
    )
    const { selectedKey } = this.#state
    if (selectedKey === this.#seen) return
    this.#seen = selectedKey
    this.#root.querySelector('.tr.sel')?.scrollIntoView({ block: 'nearest' })
  }
}
