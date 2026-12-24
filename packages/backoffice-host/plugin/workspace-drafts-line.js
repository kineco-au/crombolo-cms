/**
 * Story 784: at the top of a page's, media item's or Library item's screen, the person's own
 * workspaces that change it, latest first, and who else is changing it, each opened there in one
 * click where the person may open it (`workspace-drafts-model.js`). Drawn by
 * `crombolo-screen-banner`.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { switchWorkspace } from './workspace-choosing.js'
import { tabWorkspace } from './workspace-client.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'
import {
  agoTitle,
  agoWords,
  DRAFT_ENTITY_TYPES,
  draftLines,
  draftsOf,
  DRAFT_WORDS as W,
} from './workspace-drafts-model.js'

const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const CHEVRON = html`<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
  <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8"></path>
</svg>`

export class CromboloDraftsLineElement extends LitElement {
  static properties = {
    entityType: { attribute: false },
    unique: { attribute: false },
    _answer: { state: true },
    _open: { state: true },
  }

  #reread = () => this.#read()

  connectedCallback() {
    super.connectedCallback()
    globalThis.window?.addEventListener(WORKSPACE_CHOSEN, this.#reread)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    globalThis.window?.removeEventListener(WORKSPACE_CHOSEN, this.#reread)
  }

  willUpdate(changed) {
    if (changed.has('unique') || changed.has('entityType')) this.#read()
  }

  async #read() {
    const item = String(this.unique ?? '')
    this._answer = undefined
    if (!DRAFT_ENTITY_TYPES.includes(this.entityType) || !KEY.test(item)) return
    const answer = await draftsOf(item)
    if (String(this.unique ?? '') === item) this._answer = answer ?? undefined
  }

  #openThere(workspace) {
    for (const menu of this.renderRoot.querySelectorAll('uui-popover-container'))
      menu.hidePopover?.()
    switchWorkspace(workspace.key).catch(() => {})
  }

  #menu(id, label, rows) {
    return html`<span class="holder">
      <button
        type="button"
        class="b"
        popovertarget=${id}
        aria-haspopup="menu"
        aria-expanded=${this._open === id ? 'true' : 'false'}
      >${label}${CHEVRON}</button>
      <uui-popover-container
        id=${id}
        margin="6"
        placement="bottom-start"
        @toggle=${(event) => {
          this._open = event.newState === 'open' ? id : undefined
        }}
      >
        <div role="menu" class="menu" aria-label=${label}>${rows}</div>
      </uui-popover-container>
    </span>`
  }

  #row(name, at, workspace) {
    const words = html`<strong>${name}</strong><span class="when">${agoTitle(at)}</span>`
    return workspace
      ? html`<button type="button" role="menuitem" class="m" @click=${() => this.#openThere(workspace)}>${words}</button>`
      : html`<div role="menuitem" aria-disabled="true" class="m still">${words}</div>`
  }

  #openButton(workspace) {
    return html`<button type="button" class="b" @click=${() => this.#openThere(workspace)}>${W.open}</button>`
  }

  #own(own) {
    const { workspace, at } = own.first
    return html`<div class="l">
      <span>${W.mine} <strong>${workspace.name}</strong>, ${agoWords(at)}</span>
      ${this.#openButton(workspace)}
      ${
        own.rest.length > 0
          ? this.#menu(
              'more',
              W.more(own.rest.length),
              own.rest.map((d) => this.#row(d.workspace.name, d.at, d.workspace)),
            )
          : nothing
      }
    </div>`
  }

  #others(others) {
    if (others.length > 1)
      return html`<div class="l">
        <span>${W.others(others.length)}</span>
        ${this.#menu(
          'who',
          W.who,
          others.map((d) => this.#row(W.row(d.owner, d.workspace?.name), d.at, d.workspace)),
        )}
      </div>`
    const [{ owner, workspace, at }] = others
    if (!workspace) return html`<div class="l"><span>${W.hidden(owner, agoWords(at))}</span></div>`
    return html`<div class="l">
      <span>${W.theirs(owner)} <strong>${workspace.name}</strong>, ${agoWords(at)}</span>
      ${this.#openButton(workspace)}
    </div>`
  }

  render() {
    if (!this._answer) return nothing
    const { own, others } = draftLines(this._answer, tabWorkspace()?.key ?? null)
    if (!own && !others) return nothing
    return html`${own ? this.#own(own) : nothing}${others ? this.#others(others) : nothing}`
  }

  static styles = css`
    :host {
      display: block;
    }
    .l {
      background: #dde8f3;
      color: #1d3f63;
      padding: 4px 20px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 16px;
      min-height: 54px;
      box-sizing: border-box;
      border-bottom: 1px solid #bccfe2;
    }
    .holder {
      position: relative;
      display: inline-flex;
    }
    .b {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-height: 44px;
      padding: 0 20px;
      border: 1px solid #1d3f63;
      border-radius: 999px;
      background: #ffffff;
      color: #1d3f63;
      font: inherit;
      font-weight: 700;
      cursor: pointer;
      box-sizing: border-box;
    }
    .b:focus-visible,
    .m:focus-visible {
      outline: 2px solid #1b5fa8;
      outline-offset: 2px;
    }
    .menu {
      width: 340px;
      box-sizing: border-box;
      background: #ffffff;
      color: #2b1a13;
      border: 1px solid #e5d5c8;
      border-radius: 8px;
      box-shadow: 0 6px 20px rgba(74, 44, 31, 0.2);
      padding: 6px;
      display: flex;
      flex-direction: column;
    }
    .m {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 44px;
      padding: 0 12px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: #2b1a13;
      font: inherit;
      text-align: left;
      cursor: pointer;
      box-sizing: border-box;
    }
    button.m:hover {
      background: #f1e6da;
    }
    .m.still {
      cursor: default;
    }
    .when {
      color: #6b5247;
      white-space: nowrap;
    }
  `
}

if (!customElements.get('crombolo-drafts-line'))
  customElements.define('crombolo-drafts-line', CromboloDraftsLineElement)
