/**
 * Story 842: what goes with something a workspace takes away (`crombolo-losing-pages`), "12 pages
 * lose their subtitle, 2 edited": its number opens the list of those pages.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { base as backOffice } from './api.js'
import { MORE_AT_ONCE, pagesShown, pageTags, WHOLE_LIST } from './workspace-losses-model.js'
import { itemPath } from './workspace-marked.js'

export class CromboloLosingPages extends LitElement {
  static properties = {
    loss: { attribute: false },
    /** `(id, skip, take)`, answering `{ total, hidden, items }`. */
    read: { attribute: false },
    /** Its links open beside, as from a dialog over the page. */
    apart: { type: Boolean },
    _open: { state: true },
    _found: { state: true },
    _more: { state: true },
    _said: { state: true },
  }

  constructor() {
    super()
    this._open = false
    this._more = false
    this._said = ''
  }

  willUpdate(changed) {
    const was = changed.get('loss')
    if (!was || (was.id === this.loss.id && was.loses === this.loss.loses)) return
    this._found = undefined
    this._more = false
    if (this._open) this.#read(0, WHOLE_LIST)
  }

  async #read(skip, take) {
    const { id } = this.loss
    this._said = ''
    try {
      const found = await this.read(id, skip, take)
      if (id === this.loss.id)
        this._found = { ...found, items: [...(skip > 0 ? this._found.items : []), ...found.items] }
    } catch (error) {
      this._said = error.message
    }
  }

  #toggle() {
    this._open = !this._open
    if (this._open && !this._found) this.#read(0, WHOLE_LIST)
  }

  async #showMore() {
    const { total, hidden, items } = this._found
    if (this._more || items.length < total - hidden) await this.#read(items.length, MORE_AT_ONCE)
    this._more = true
  }

  render() {
    if (!this.loss?.loses) return nothing
    if (!this.loss.pages) return html`<span class="none">${this.loss.loses}</span>`
    return html`<button
        type="button"
        class="link"
        aria-expanded=${this._open ? 'true' : 'false'}
        @click=${() => this.#toggle()}
      >${this.loss.loses}</button>
      ${this._open ? this.#pages() : nothing}`
  }

  #pages() {
    if (this._said) return html`<p class="said" role="alert">${this._said}</p>`
    if (!this._found) return html`<uui-loader></uui-loader>`
    const shown = pagesShown(this._found, this._more)
    return html`<ul>
      ${shown.pages.map(
        (page) => html`<li>
          <a
            href=${`${backOffice()}/${itemPath('page', page.key)}`}
            target=${this.apart ? '_blank' : '_self'}
          >${page.name}</a>
          ${page.where.length > 0 ? html`<span class="none">${page.where.join(' › ')}</span>` : nothing}
          ${pageTags(page).map((tag) => html`<span class=${`tag ${tag.color}`}>${tag.says}</span>`)}
        </li>`,
      )}
      ${
        shown.more
          ? html`<li><button type="button" class="link" @click=${() => this.#showMore()}>${shown.more}</button></li>`
          : nothing
      }
      ${shown.hidden ? html`<li class="none">${shown.hidden}</li>` : nothing}
    </ul>`
  }

  static styles = css`
    :host {
      display: block;
      min-width: 0;
      font-weight: 400;
    }
    .none {
      color: var(--uui-color-text-alt);
    }
    .link {
      min-height: 28px;
      padding: 3px 0;
      border: 0;
      background: none;
      color: var(--uui-color-interactive-emphasis);
      font: inherit;
      text-align: left;
      text-decoration: underline;
      cursor: pointer;
    }
    .link:focus-visible,
    a:focus-visible {
      outline: 2px solid var(--uui-color-focus);
      outline-offset: 2px;
    }
    ul {
      list-style: none;
      margin: var(--uui-size-space-2) 0 0;
      padding: 0 0 0 14px;
      border-left: 1px solid var(--uui-color-border);
    }
    li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 14px;
      min-height: 38px;
    }
    a {
      color: var(--uui-color-interactive-emphasis);
    }
    .tag {
      padding: 3px 12px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 700;
      white-space: nowrap;
    }
    .positive {
      background: #d5ecdd;
      color: #14532f;
    }
    .edited {
      background: #dbe8f7;
      color: #1b4a7a;
    }
    .danger {
      background: #fbe3e0;
      color: #7a1f14;
    }
    .off {
      background: #e9ded5;
      color: #4a2c1f;
    }
    .said {
      margin: 0;
      color: var(--uui-color-danger-standalone);
    }
  `
}

if (!customElements.get('crombolo-losing-pages'))
  customElements.define('crombolo-losing-pages', CromboloLosingPages)
