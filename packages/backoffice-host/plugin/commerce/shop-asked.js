/**
 * What the shop's two pickers share (story 566): asking the shop for what is picked and for what
 * is typed, a busy shop asked again, and what is said when it cannot be asked. What is picked, and
 * how a page stores it, is each picker's own.
 */
import { UMB_DOCUMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/document'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { searchShop, shopItems, usedOn } from './commerce-client.js'
import { otherPages, references, retryAfter } from './picker-model.js'
import { itemStyles, renderItem, renderUsedOn } from './picker-parts.js'

const TYPING_PAUSE_MS = 300

/** A picker gives `asks`: the `kind` of item and, where it is kept to one, the `collection`. */
export class CromboloShopPickerElement extends UmbLitElement {
  static properties = {
    value: { attribute: false },
    config: { attribute: false },
    _items: { state: true },
    _results: { state: true },
    _query: { state: true },
    _problem: { state: true },
    _usedOn: { state: true },
    _page: { state: true },
  }

  #typing
  #retry
  #loaded

  constructor() {
    super()
    this._items = []
    this._results = undefined
    this._query = ''
    this._problem = undefined
    this._usedOn = []
    this._page = undefined
    this.consumeContext(UMB_DOCUMENT_WORKSPACE_CONTEXT, (context) => {
      if (!context) return
      this.observe(context.unique, (unique) => {
        this._page = unique ? String(unique) : undefined
      })
    })
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    clearTimeout(this.#typing)
    clearTimeout(this.#retry)
  }

  updated(changed) {
    if (changed.has('value')) this.load()
  }

  get refs() {
    return references(this.value)
  }

  /** Whether the shop has answered for what is picked. */
  get answered() {
    return this.#loaded !== undefined
  }

  /** Takes `refs` as answered for, with `items`, so the shop is not asked for them. */
  known(refs, items) {
    this.#loaded = JSON.stringify(refs)
    this._items = items
  }

  /** Asks again after the time a busy shop gave, keeping what is on screen. */
  #failed(error, again) {
    this._problem = error.busy ? 'The shop is busy. Trying again…' : error.message
    clearTimeout(this.#retry)
    if (error.busy) this.#retry = setTimeout(again, retryAfter(error.retryAfter) * 1000)
  }

  async load() {
    const { refs } = this
    const key = JSON.stringify(refs)
    if (key === this.#loaded) return
    const { kind } = this.asks
    try {
      const items = await shopItems(kind, refs)
      if (JSON.stringify(this.refs) !== key) return
      this.known(refs, items)
      this._problem = undefined
      this._usedOn = await usedOn(kind, refs)
    } catch (error) {
      this.#failed(error, () => this.load())
    }
  }

  #typed(event) {
    this._query = event.target.value
    clearTimeout(this.#typing)
    this.#typing = setTimeout(() => this.#search(), TYPING_PAUSE_MS)
  }

  async #search() {
    const query = this._query.trim()
    if (!query) {
      this._results = undefined
      return
    }
    try {
      const page = await searchShop(query, this.asks)
      if (this._query.trim() !== query) return
      this._results = page.items ?? []
      this._problem = undefined
    } catch (error) {
      this.#failed(error, () => this.#search())
    }
  }

  change(value) {
    this.value = value
    this.dispatchEvent(new Event('change'))
  }

  renderProblem() {
    return this._problem ? html`<p class="problem" role="status">${this._problem}</p>` : nothing
  }

  /** What is picked: its item, or the reference where it is `missing`, and the pages it is on. */
  renderPicked({ item, ref }, missing) {
    return html`${renderItem(item, { missing, ref })}
    ${renderUsedOn(otherPages(ref, this._usedOn, this._page))}`
  }

  renderFind(words) {
    return html`<uui-input
      label=${words}
      placeholder=${words}
      .value=${this._query}
      @input=${this.#typed}
    ></uui-input>`
  }

  /** What was found, `none` said of nothing, each with a button to `pick` it unless `taken`. */
  renderResults({ none, label, pick, taken = () => false }) {
    if (!this._results) return nothing
    if (this._results.length === 0) return html`<p class="none">${none}</p>`
    return html`<ul class="results">
      ${this._results.map(
        (item) => html`<li>
          ${renderItem(item)}
          <uui-button
            look="secondary"
            label=${label}
            ?disabled=${taken(item)}
            @click=${() => pick(item)}
          ></uui-button>
        </li>`,
      )}
    </ul>`
  }

  static styles = [
    itemStyles,
    css`
      :host {
        display: block;
      }
      li {
        display: flex;
        align-items: center;
        gap: var(--uui-size-space-3, 9px);
        padding: var(--uui-size-space-2, 6px) 0;
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      uui-input {
        width: 100%;
      }
      .problem,
      .none {
        margin: 0 0 var(--uui-size-space-3, 9px);
        color: var(--uui-color-text-alt, #666);
      }
    `,
  ]
}
