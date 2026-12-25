/**
 * `crombolo-preview-apps`: what the fork's preview bar holds (story 582). Its apps side by side, and
 * where they do not fit, *Page tools* and a button that opens the others.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { foldFor, staysInBar } from './preview-bar-model.js'

const folds = (manifest) => !staysInBar(manifest)

export class CromboloPreviewAppsElement extends LitElement {
  static properties = { folded: { type: Boolean, reflect: true } }

  #fold = { folded: false }
  #sized = new ResizeObserver(() => this.#measure())
  /** Umbraco's app is 920 pixels wide at the least, which cuts the page off in a narrower window. */
  #narrow = Object.assign(document.createElement('style'), {
    textContent: 'umb-app { min-width: 0; }',
  })

  constructor() {
    super()
    this.folded = false
  }

  connectedCallback() {
    super.connectedCallback()
    this.#sized.observe(this)
    window.addEventListener('resize', this.#measure)
    document.head.append(this.#narrow)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#sized.disconnect()
    window.removeEventListener('resize', this.#measure)
    this.#narrow.remove()
  }

  firstUpdated() {
    this.#sized.observe(this.#row)
  }

  updated() {
    // Folding changed what it is measured by.
    this.#measure()
  }

  get #row() {
    return this.renderRoot.querySelector('#row')
  }

  #measure = () => {
    if (!this.#row || this.folded !== this.#fold.folded) return
    this.#fold = foldFor(this.#fold, {
      window: window.innerWidth,
      room: this.clientWidth,
      row: this.#row.offsetWidth,
    })
    this.folded = this.#fold.folded
  }

  /** Pressed beside the menu's apps: on what it lays over the page, which is another document. */
  #beside = (event) => {
    if (this.folded && event.target === event.currentTarget) event.currentTarget.hidePopover()
  }

  /** The browser gives focus back to its document's own elements, not to one in here. */
  #closing = (event) => {
    if (!this.folded || event.newState !== 'closed') return
    if (event.currentTarget.contains(this.renderRoot.activeElement))
      this.renderRoot.querySelector('button').focus()
  }

  render() {
    return html`<div id="row">
      <umb-extension-slot type="previewApp" .filter=${staysInBar}></umb-extension-slot>
      <div id="rest" popover=${this.folded ? 'auto' : nothing} @click=${this.#beside} @beforetoggle=${this.#closing}>
        <umb-extension-slot type="previewApp" .filter=${folds}></umb-extension-slot>
      </div>
      ${
        this.folded
          ? html`<button type="button" aria-label="More" popovertarget="rest">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="8" r="1.4" /><circle cx="8" cy="8" r="1.4" /><circle cx="13" cy="8" r="1.4" /></svg>
            </button>`
          : nothing
      }
    </div>`
  }

  static styles = css`
    :host {
      flex: 1;
      min-width: 0;
      display: flex;
      justify-content: flex-end;
    }
    #row {
      flex: none;
      display: flex;
      align-items: stretch;
      gap: var(--uui-size-space-2, 6px);
    }
    #rest {
      display: contents;
    }
    #rest[popover] {
      display: none;
      inset: 40px 0 auto auto;
      box-sizing: border-box;
      min-width: 220px;
      max-width: 100%;
      margin: 0;
      padding: var(--uui-size-space-1, 3px);
      border: 0;
      overflow: visible;
      background: var(--uui-color-header-surface, #000);
      color: #fff;
      box-shadow: var(--uui-shadow-depth-3);
      --uui-button-content-align: left;
      --uui-button-background-color: transparent;
      --uui-button-background-color-hover: var(--uui-color-positive);
    }
    #rest:popover-open {
      display: flex;
      flex-direction: column;
    }
    #rest:popover-open::before {
      content: '';
      position: fixed;
      inset: 40px 0 0;
      z-index: -1;
    }
    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 44px;
      padding: 0;
      border: 0;
      background: var(--uui-color-positive);
      color: #fff;
      cursor: pointer;
    }
    button:hover {
      background: var(--uui-color-positive-emphasis);
    }
    button:focus-visible {
      outline: 2px solid var(--uui-color-focus, #1b5fa8);
      outline-offset: -2px;
    }
  `
}

customElements.define('crombolo-preview-apps', CromboloPreviewAppsElement)
