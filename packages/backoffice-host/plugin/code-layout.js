/**
 * Story 759: the one layout of a component's code editor, for every kind of component: the
 * editor edge to edge, a panel at its right that opens and closes, and what stands below both.
 * docs/backoffice-hosting.md, "A component's code editor".
 *
 * - the default slot: the editor;
 * - `panel`: what the panel holds, under `heading`; with no heading there is no panel;
 * - `foot`: a footer, for a screen that has none of its own.
 */
import { css, html, nothing, svg } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { keepPanel, panelIsNarrow, panelLeftOpen, panelShows } from './code-panel.js'

const HIDE = svg`<path d="M13 6l6 6-6 6M5 5v14"></path>`
const SHOW = svg`<path d="M11 6l-6 6 6 6M19 5v14"></path>`

export class CromboloCodeLayoutElement extends UmbLitElement {
  static properties = {
    heading: {},
    narrow: { type: Boolean, reflect: true },
    _leftOpen: { state: true },
  }

  #resized = new ResizeObserver(([entry]) => {
    // Hidden, as while a question takes the screen's place, it has no width to go by.
    if (entry.contentRect.width > 0) this.narrow = panelIsNarrow(entry.contentRect.width)
  })

  constructor() {
    super()
    this._leftOpen = panelLeftOpen()
  }

  connectedCallback() {
    super.connectedCallback()
    this.#resized.observe(this)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#resized.disconnect()
  }

  #turn(open) {
    this._leftOpen = open
    keepPanel(open)
  }

  #panel() {
    // Drawn once the width is known, so a panel nobody has chosen does not open and shut.
    if (!this.heading || this.narrow === undefined) return nothing
    const open = panelShows(this._leftOpen, this.narrow)
    return html`<aside aria-label=${this.heading} ?open=${open}>
      <div id="top">
        <h2 ?hidden=${!open}>${this.heading}</h2>
        <button
          type="button"
          aria-expanded=${open ? 'true' : 'false'}
          aria-controls="inside"
          aria-label=${`${open ? 'Hide' : 'Show'} the ${this.heading.toLowerCase()} panel`}
          @click=${() => this.#turn(!open)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">${open ? HIDE : SHOW}</svg>
        </button>
      </div>
      <div id="inside" ?hidden=${!open}><slot name="panel"></slot></div>
    </aside>`
  }

  render() {
    // The panel and the foot come before the editor, which keeps Tab for indenting; they are
    // drawn after it.
    return html`${this.#panel()}<slot name="foot"></slot>
      <div id="code" class=${this.heading ? 'with-panel' : ''}><slot></slot></div>`
  }

  static styles = css`
    :host {
      position: relative;
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-rows: minmax(0, 1fr) auto;
      height: 100%;
    }
    [hidden] {
      display: none;
    }
    #code {
      grid-area: 1 / 1;
      min-width: 0;
      min-height: 0;
      overflow: hidden;
      isolation: isolate;
      --crombolo-code-height: 100%;
    }
    ::slotted([slot='foot']) {
      grid-area: 2 / 1 / 3 / -1;
    }
    aside {
      grid-area: 1 / 2;
      display: flex;
      flex-direction: column;
      width: 48px;
      min-height: 0;
      box-sizing: border-box;
      border-left: 1px solid var(--uui-color-border);
      background: var(--uui-color-background);
      color: var(--uui-color-text);
    }
    aside[open] {
      width: 280px;
      max-width: 100%;
    }
    :host([narrow]) .with-panel {
      margin-right: 48px;
    }
    :host([narrow]) aside {
      position: absolute;
      inset: 0 0 0 auto;
      grid-area: 1 / 1 / 2 / -1;
      z-index: 1;
    }
    :host([narrow]) aside[open] {
      box-shadow: var(--uui-shadow-depth-3);
    }
    #top {
      display: flex;
      align-items: center;
      justify-content: center;
      flex: none;
      padding: 2px 0;
    }
    [open] #top {
      padding: 2px 4px 2px var(--uui-size-space-5);
      border-bottom: 1px solid var(--uui-color-border);
    }
    h2 {
      flex: 1;
      min-width: 0;
      margin: 0;
      font-size: var(--uui-type-default-size);
      line-height: 1.4;
    }
    button {
      display: grid;
      place-items: center;
      flex: none;
      width: 44px;
      height: 44px;
      padding: 0;
      border: 0;
      border-radius: var(--uui-border-radius);
      background: none;
      color: inherit;
      cursor: pointer;
    }
    button:hover {
      background: var(--uui-color-surface-emphasis);
    }
    button:focus-visible {
      outline: 2px solid var(--uui-color-focus);
      outline-offset: -2px;
    }
    svg {
      width: 16px;
      height: 16px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    #inside {
      flex: 1;
      min-height: 0;
      overflow: auto;
      overflow-wrap: anywhere;
    }
  `
}

if (!customElements.get('crombolo-code-layout'))
  customElements.define('crombolo-code-layout', CromboloCodeLayoutElement)
