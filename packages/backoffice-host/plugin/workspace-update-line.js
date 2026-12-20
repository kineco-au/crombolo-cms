/**
 * "Changed in Main" on an item's own screen (story 679): a line at the top of what the
 * screen shows, with *See changes* (story 668), opening the item in the Changes list, and
 * *Update from Main* at its end, while Main has changed the item since the tab's
 * workspace's copy of it began; the update disabled while the workspace is read only. Where both changed
 * it, the update view takes the screen's place until it is updated or left. Drawn by
 * `crombolo-screen-banner`, the place the fork gives the top of an item's screen.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { changesPanel } from './workspace-changes.js'
import { CHANGED_IN_MAIN, changedInMainLine, UPDATE_LABEL } from './workspace-client.js'
import { marksNow, watchMarks } from './workspace-marks.js'
import { SEE_CHANGES } from './workspace-request-model.js'
import { beginUpdate } from './workspace-update.js'

/** The line on each item's screen now open, by the item's `unique`. */
const lines = new Map()

/** Opens the update for an item whose screen shows the line; false where none does. */
export function updateOnScreen(unique) {
  const line = lines.get(String(unique))
  if (!line?.isConnected || !line.found) return false
  line.begin()
  return true
}

export class CromboloChangedInMainElement extends LitElement {
  static properties = {
    entityType: { attribute: false },
    unique: { attribute: false },
    found: { state: true },
    _asking: { state: true },
    _said: { state: true },
  }

  #stop

  constructor() {
    super()
    this._said = ''
  }

  connectedCallback() {
    super.connectedCallback()
    lines.set(String(this.unique), this)
    this.#stop = watchMarks(() => this.#read())
    this.#read()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stop?.()
    this.#forget(this.unique)
  }

  willUpdate(changed) {
    if (!changed.has('unique') && !changed.has('entityType')) return
    if (changed.has('unique')) this.#forget(changed.get('unique'))
    if (this.isConnected) lines.set(String(this.unique), this)
    this.#ask(undefined)
    this.#read()
  }

  #forget(unique) {
    if (lines.get(String(unique)) === this) lines.delete(String(unique))
  }

  #read() {
    this.found = changedInMainLine(marksNow(), this.entityType, this.unique)
    if (!this.found) this.#ask(undefined)
  }

  /** The update view's question, which takes the screen's place while there is one. */
  #ask(diff) {
    if (this._asking === diff) return
    this._asking = diff
    this.dispatchEvent(new CustomEvent('crombolo-fills', { detail: diff !== undefined }))
  }

  async begin() {
    if (!this.found || this.found.readOnly) return
    this._said = ''
    try {
      const begun = await beginUpdate(this.found.workspace.key, this.#item())
      if (begun.done) return location.reload()
      this.#ask(begun.diff)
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
        @crombolo-cancel=${() => this.#ask(undefined)}
      ></crombolo-update-view>`
    if (!this.found) return nothing
    return html`<div class="line">
      <span>${CHANGED_IN_MAIN}</span>
      <button
        type="button"
        class="link"
        @click=${() => changesPanel(this.found.workspace, this, { item: this.#item() })}
      >${SEE_CHANGES}</button>
      ${this._said ? html`<span class="said" role="alert">${this._said}</span>` : nothing}
      <uui-button class="end" look="outline" compact label=${UPDATE_LABEL} ?disabled=${this.found.readOnly} @click=${() => this.begin()}>${UPDATE_LABEL}</uui-button>
    </div>`
  }

  static styles = css`
    :host {
      display: block;
    }
    .line {
      background: #dde8f3;
      color: #1d3f63;
      padding: 6px 20px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 16px;
      min-height: 44px;
      box-sizing: border-box;
    }
    .link {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      font-weight: 700;
      text-decoration: underline;
      cursor: pointer;
    }
    .end {
      margin-left: auto;
    }
    .said {
      color: var(--uui-color-danger, #a03d22);
    }
  `
}

if (!customElements.get('crombolo-changed-in-main'))
  customElements.define('crombolo-changed-in-main', CromboloChangedInMainElement)
