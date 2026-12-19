/**
 * "Changed in Main" on an item's own screen (story 679): a line at the top of what the
 * screen shows, with *Update from Main*, while Main has changed the item since the tab's
 * workspace's copy of it began; disabled while the workspace is read only. Where both changed
 * it, the update view takes the screen's place until it is updated or left. Placed by a
 * workspace context, as the plugin cannot add to the fork's screens otherwise.
 */
import { UmbControllerBase } from '@umbraco-cms/backoffice/class-api'
import { UMB_ENTITY_CONTEXT } from '@umbraco-cms/backoffice/entity'
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { CHANGED_IN_MAIN, changedInMainOf, UPDATE_LABEL } from './workspace-client.js'
import { marksNow, watchMarks } from './workspace-marks.js'
import { undoTarget } from './workspace-undo.js'
import { beginUpdate } from './workspace-update.js'

/** The line on each item's screen now open, by the item's `unique`. */
const lines = new Map()

/** Opens the update for an item whose screen is open; false where none is. */
export function updateOnScreen(unique) {
  const line = lines.get(String(unique))
  if (!line?.isConnected) return false
  line.begin()
  return true
}

export class CromboloChangedInMainElement extends LitElement {
  static properties = {
    unique: { attribute: false },
    found: { attribute: false },
    readOnly: { attribute: false },
    _asking: { state: true },
    _said: { state: true },
  }

  constructor() {
    super()
    this._said = ''
  }

  connectedCallback() {
    super.connectedCallback()
    lines.set(String(this.unique), this)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    if (lines.get(String(this.unique)) === this) lines.delete(String(this.unique))
    this.#shown(true)
  }

  /** What the screen shows besides this line, hidden while the update view takes its place. */
  #shown(on) {
    for (const sibling of this.parentElement?.children ?? [])
      if (sibling !== this && !sibling.hasAttribute('slot'))
        sibling.style.display = on ? '' : 'none'
  }

  async begin() {
    if (this.readOnly || !this.found) return
    this._said = ''
    try {
      const begun = await beginUpdate(this.found.workspace.key, this.#item())
      if (begun.done) return location.reload()
      this._asking = begun.diff
      this.#shown(false)
    } catch (error) {
      this._said = error.message
    }
  }

  #item() {
    const { target } = this.found
    return 'page' in target ? { page: target.page } : { path: target.path }
  }

  render() {
    if (this._asking)
      return html`<crombolo-update-view
        .workspaceKey=${this.found.workspace.key}
        .item=${this.#item()}
        .name=${this.found.target.name}
        .diff=${this._asking}
        @crombolo-updated=${() => location.reload()}
        @crombolo-cancel=${() => {
          this._asking = undefined
          this.#shown(true)
        }}
      ></crombolo-update-view>`
    return html`<div class="line">
      <span>${CHANGED_IN_MAIN}</span>
      <uui-button look="outline" label=${UPDATE_LABEL} ?disabled=${this.readOnly} @click=${() => this.begin()}>${UPDATE_LABEL}</uui-button>
      ${this._said ? html`<span class="said" role="alert">${this._said}</span>` : nothing}
    </div>`
  }

  static styles = css`
    :host {
      display: block;
    }
    .line {
      background: #dde8f3;
      color: #1d3f63;
      padding: 6px 32px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 16px;
      min-height: 44px;
      box-sizing: border-box;
    }
    .said {
      color: var(--uui-color-danger, #a03d22);
    }
  `
}

customElements.define('crombolo-changed-in-main', CromboloChangedInMainElement)

/** The first element matching `selector` at or below `root`, through shadow roots. */
function findDeep(root, selector, depth = 0) {
  if (!root || depth > 8) return undefined
  const found = root.querySelector?.(selector)
  if (found) return found
  for (const each of root.querySelectorAll?.('*') ?? [])
    if (each.shadowRoot) {
      const inside = findDeep(each.shadowRoot, selector, depth + 1)
      if (inside) return inside
    }
  return undefined
}

/** Keeps the line on an item's screen while it is marked "Changed in Main". */
export class CromboloChangedInMainLine extends UmbControllerBase {
  #unique
  #stop
  #line
  #timer

  constructor(host) {
    super(host)
    this.consumeContext(UMB_ENTITY_CONTEXT, (entity) => {
      this.observe(entity?.unique, (unique) => {
        this.#unique = unique
        this.#place()
      })
    })
    this.#stop = watchMarks(() => this.#place())
  }

  #place(tries = 0) {
    clearTimeout(this.#timer)
    const unique = this.#unique
    const found = unique === undefined || unique === null ? undefined : undoTarget(unique)
    const marked = found !== undefined && changedInMainOf(marksNow().marks, unique)
    if (!marked) {
      this.#line?.remove()
      this.#line = undefined
      return
    }
    const readOnly = marksNow().marks?.readOnly === true
    if (this.#line?.isConnected && this.#line.unique === unique) {
      this.#line.found = found
      this.#line.readOnly = readOnly
      return
    }
    const host = this.getHostElement?.()
    const editor = findDeep(host?.shadowRoot ?? host, 'umb-workspace-editor')
    const layout = editor?.shadowRoot?.querySelector('umb-body-layout')
    // The screen draws after its context is made: looked for again until it is there.
    if (!layout) {
      if (tries < 40) this.#timer = setTimeout(() => this.#place(tries + 1), 250)
      return
    }
    this.#line?.remove()
    const line = document.createElement('crombolo-changed-in-main')
    line.unique = unique
    line.found = found
    line.readOnly = readOnly
    layout.insertBefore(line, layout.firstChild)
    this.#line = line
  }

  destroy() {
    clearTimeout(this.#timer)
    this.#stop?.()
    this.#line?.remove()
    super.destroy()
  }
}

export { CromboloChangedInMainLine as api }
