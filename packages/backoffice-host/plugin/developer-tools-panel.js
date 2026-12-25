/**
 * The Page tools panel (story 800): at the side of the preview, at its bottom or in a window
 * of its own, with a tab for each tool. *Edit* is the page's own editor, in a frame that stays as it
 * is while another tab is shown (story 582). It is drawn as plain elements in a root of its own, so it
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
import { PAGE_EDITOR_PATH } from './page-editor-model.js'
import { editorIn } from './page-editor-told.js'
import { sharingTool, valuesTool } from './page-tools-data.js'
import { editTool } from './page-tools-edit-tool.js'
import { CHOSEN_KEY, writeStored } from './workspace-contract.js'

/** The tools of whoever edits pages, in the order of their tabs, and with Code's own after them. */
export const toolsFor = (code) =>
  code
    ? [
        editTool,
        dataTool,
        headTool,
        componentsTool,
        activityTool,
        logsTool,
        timingTool,
        routeTool,
        problemsTool,
      ]
    : [editTool, valuesTool, sharingTool]

/** Narrower than this there is no room for the page and the panel side by side. */
const NARROW = 640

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
  #tools
  #tool
  /** What hears the editor in the frame. */
  #editor = undefined
  /** Where it is now, which is not where it is kept where a browser refused the window. */
  #place = undefined
  #holder = undefined
  #root = undefined
  #popup = undefined
  /** The selected entry it last scrolled to. */
  #seen = undefined
  /** The page the panel opened on. */
  #first = undefined
  #sized = new ResizeObserver(() => this.#scale())

  /**
   * @param {{
   *   state: any, kept: any, preview: any, closed: () => void, reload: () => void,
   * }} options `kept` as `storedPanel` answers it; `preview` the preview's context
   */
  constructor({ state, kept, preview, closed, reload }) {
    this.#state = state
    this.#tools = toolsFor(state.code)
    this.#tool = this.#tools[0]
    state.shows(this.#tool.id)
    state.showTool = (id) => {
      this.#show(this.#tools.find((tool) => tool.id === id) ?? this.#tool)
      this.#root?.querySelector('[role="tab"][tabindex="0"]')?.focus()
    }
    this.#kept = kept
    this.#preview = preview
    this.#closed = closed
    this.#reload = reload
    window.addEventListener('resize', this.#resized)
    window.addEventListener('pagehide', this.#leave)
    const wrapper = preview.getIFrameWrapper()
    if (wrapper) this.#sized.observe(wrapper)
  }

  /** Opens it where it is kept, or as asked: at the side where the browser opens no window. */
  open(place = this.#kept.place) {
    // At the side or the bottom it is one panel, so its editor stays as it is.
    if (this.#holder && this.#place !== 'window' && place !== 'window') {
      this.#place = place
      this.#fit()
      this.draw()
      return
    }
    this.#clear()
    this.#place = place === 'window' && !this.#openWindow() ? 'side' : place
    const doc = this.#popup?.document ?? document
    this.#holder = doc.createElement('div')
    this.#root = this.#holder.attachShadow({ mode: 'open' })
    doc.body.append(this.#holder)
    this.#editor = editorIn(
      {
        frame: () => this.#root?.querySelector('iframe'),
        heard: (said) => this.#state.edit.heard(said),
      },
      doc.defaultView,
      location.origin,
    )
    this.#fit()
    this.draw()
  }

  close() {
    this.#sized.disconnect()
    this.#clear()
    window.removeEventListener('resize', this.#resized)
    window.removeEventListener('pagehide', this.#leave)
  }

  #leave = () => this.#clear()

  /** Says something to the page's editor. */
  askEditor(does, more) {
    this.#editor?.ask(does, more)
  }

  /** Whether the panel may go, with what is unsaved in its editor. */
  mayClose() {
    if (this.#state.edit.open?.changed && !this.#popup?.closed) this.#show(this.#tools[0])
    return this.#popup?.closed ? Promise.resolve(true) : this.#state.edit.mayLeave()
  }

  focusPick() {
    this.#root?.querySelector('.pick')?.focus()
  }

  #show(tool) {
    this.#tool = tool
    this.#state.shows(tool.id)
    this.draw()
  }

  #clear() {
    const popup = this.#popup
    this.#popup = undefined
    this.#editor?.stop()
    this.#editor = undefined
    if (this.#holder) this.#state.edit.gone()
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

  /** Where the panel is, which in a narrow window is not the side. */
  get #shownAt() {
    return this.#place === 'side' && window.innerWidth < NARROW ? 'bottom' : this.#place
  }

  get #room() {
    return this.#shownAt === 'side' ? window.innerWidth : window.innerHeight
  }

  /** Gives the page what the panel leaves. */
  #fit = () => {
    if (!this.#holder || this.#place === 'window') return
    const at = this.#shownAt
    const size = clampSize(at, this.#kept[at], this.#room)
    const side = at === 'side'
    this.#give(side ? `${size}px` : '', side ? '' : `${size}px`)
    this.#holder.style.cssText = side
      ? `position:fixed;z-index:0;top:40px;right:0;bottom:0;width:${size}px`
      : `position:fixed;z-index:0;left:0;right:0;bottom:0;height:${size}px`
  }

  #resized = () => {
    this.#fit()
    this.draw()
  }

  #resize(size) {
    this.#kept[this.#shownAt] = clampSize(this.#shownAt, size, this.#room)
    storePanel(this.#kept)
    this.#fit()
    this.draw()
  }

  async #put(place) {
    if (place === this.#place) return
    const moves = place === 'window' || this.#place === 'window'
    if (moves && !(await this.mayClose())) return
    this.#kept.place = place
    storePanel(this.#kept)
    this.open(place)
    this.#root.querySelector(`[data-place="${this.#place}"]`)?.focus()
  }

  #onEdgeKey = (event) => {
    const next = sizeForKey(this.#shownAt, event.key, this.#kept[this.#shownAt], this.#room)
    if (next === undefined) return
    event.preventDefault()
    this.#resize(next)
  }

  #onEdgeDown = (event) => {
    const edge = event.currentTarget
    edge.setPointerCapture(event.pointerId)
    const move = (e) =>
      this.#resize(
        this.#shownAt === 'side' ? window.innerWidth - e.clientX : window.innerHeight - e.clientY,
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
    const at = this.#shownAt
    const { min, max } = limitsOf(at, this.#room)
    return html`<div
      class="edge"
      role="separator"
      tabindex="0"
      aria-label="Resize Page tools"
      aria-orientation=${at === 'side' ? 'vertical' : 'horizontal'}
      aria-valuenow=${clampSize(at, this.#kept[at], this.#room)}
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
    const all = this.#tools
    this.#show(all[(all.indexOf(this.#tool) + step + all.length) % all.length])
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
      @click=${() => this.#show(tool)}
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

  /** The page's editor, from the first report on: whatever tab is shown, it stays. */
  #editorFrame() {
    const { report } = this.#state
    if (!this.#root.querySelector('iframe')) {
      if (!report) return nothing
      this.#chooseWorkspace()
    }
    return html`<iframe
      class="editor"
      title="Edit"
      src=${this.#editorAddress}
      ?hidden=${this.#tool.id !== 'edit'}
    ></iframe>`
  }

  /** The editor works where the preview does. */
  #chooseWorkspace() {
    const { sessionStorage } = this.#popup ?? window
    writeStored(CHOSEN_KEY, this.#state.report?.workspace ?? undefined, sessionStorage)
  }

  /** Loads the editor again, for a preview now in another workspace. */
  restartEditor() {
    const frame = this.#root?.querySelector('iframe')
    if (!frame) return
    this.#chooseWorkspace()
    this.#state.edit.gone()
    frame.contentWindow.location.replace(this.#editorAddress)
  }

  /** One address for as long as the frame is there: it goes on by itself. */
  get #editorAddress() {
    const { key } = this.#firstPage
    return new URL(`section/${PAGE_EDITOR_PATH}/document/edit/${key}`, document.baseURI).href
  }

  get #firstPage() {
    this.#first ??= this.#state.report.page
    return this.#first
  }

  /** Draws it as the state is now. */
  draw() {
    if (!this.#root) return
    const { report } = this.#state
    const doc = this.#holder.ownerDocument
    if (this.#popup) doc.title = report ? `Page tools · ${report.page.name}` : 'Page tools'
    const place = this.#shownAt
    const editing = this.#tool.id === 'edit' && !this.#state.missing
    render(
      html`<style>${PANEL_STYLES}</style>
        <section class="pn ${place}" aria-label="Page tools">
          ${this.#edge()}
          <div class="pt">
            <span>Page tools</span>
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
            ${this.#tools.map((tool) => this.#tab(tool, report))}
          </div>
          <div
            class=${editing ? 'pb above' : 'pb'}
            id="tool"
            role="tabpanel"
            aria-labelledby="tab-${this.#tool.id}"
          >
            ${this.#shown()}
          </div>
          ${this.#editorFrame()}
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
