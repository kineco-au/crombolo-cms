/** Story 1154: a section's recycle bin as a list of what was deleted, newest first. */
import { UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { changesStyles } from './changes-styles.js'
import { personOf } from './person.js'
import { emptyBin } from './recycle-bin-actions.js'
import { binApi, watchBin } from './recycle-bin-client.js'
import {
  binOfType,
  binRow,
  hiddenSays,
  nothingSays,
  BIN_WORDS as WORDS,
} from './recycle-bin-list-model.js'
import { tagged } from './release-parts.js'
import { longMoment } from './workspace-go-live-model.js'

const TYPED_MS = 250

export default class CromboloRecycleBinListElement extends UmbLitElement {
  static properties = {
    manifest: { attribute: false },
    _list: { state: true },
    _search: { state: true },
    _me: { state: true },
    _says: { state: true },
  }

  #reads = 0
  #typing
  #stop

  constructor() {
    super()
    this._search = ''
    this._says = ''
    this.consumeContext(UMB_CURRENT_USER_CONTEXT, (user) => {
      this.observe(user?.currentUser, (person) => {
        this._me = person?.unique
      })
    })
  }

  get #kind() {
    return binOfType(this.manifest?.meta.entityType)?.kind
  }

  connectedCallback() {
    super.connectedCallback()
    this.#stop = watchBin(() => this.#read())
    if (this.hasUpdated) this.#read()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stop?.()
    clearTimeout(this.#typing)
  }

  updated(changed) {
    if (changed.has('manifest')) this.#read()
  }

  /** The first of them, or with `more`, the next after those shown. */
  async #read(more = false) {
    if (!this.#kind) return
    const read = ++this.#reads
    const shown = more ? this._list.items : []
    try {
      const list = await binApi.list(this.#kind, { search: this._search, skip: shown.length })
      if (read !== this.#reads) return
      const known = new Set(shown.map(({ key }) => key))
      this._list = {
        ...list,
        items: [...shown, ...list.items.filter(({ key }) => !known.has(key))],
      }
      this._says = ''
    } catch (error) {
      if (read === this.#reads) this._says = error.message
    }
  }

  #typed(event) {
    this._search = event.currentTarget.value
    clearTimeout(this.#typing)
    this.#typing = setTimeout(() => this.#read(), TYPED_MS)
  }

  #row(item) {
    const row = binRow(item, { me: this._me })
    return html`<li>
      <span class="words">
        <a class="name" href=${row.path}>${row.name}</a>
        <span class="quiet">${row.about}</span>
      </span>
      ${row.tags.map(tagged)}
      <span class="who">
        ${row.by ? personOf(row.by) : nothing}
        ${row.when ? html`<time class="quiet" datetime=${row.when.iso} title=${longMoment(row.when.iso)}>${row.when.says}</time>` : nothing}
      </span>
      ${row.left ? html`<span class="left">${row.left}</span>` : nothing}
    </li>`
  }

  #bar(list) {
    return html`<div slot="action-menu" class="bar">
      <uui-input
        type="search"
        label=${WORDS.search}
        placeholder=${WORDS.search}
        .value=${this._search}
        @input=${this.#typed}
      ></uui-input>
      ${
        list.may.empty
          ? html`<uui-button
              look="secondary"
              color="danger"
              label=${WORDS.empty}
              @click=${() => this.#empty()}
            ></uui-button>`
          : nothing
      }
    </div>`
  }

  /** Counted whole, whatever is being searched for. */
  async #empty() {
    const list = this._search ? await binApi.list(this.#kind).catch(() => undefined) : this._list
    if (list) await emptyBin(this, this.#kind, list)
  }

  render() {
    const list = this._list
    const none = list && nothingSays(list, this._search)
    const hidden = list && hiddenSays(list)
    const bare = list && !this._search && list.total + list.hidden === 0
    return html`<umb-body-layout headline=${WORDS.title}>
      ${list && !bare ? this.#bar(list) : nothing}
      <div class="page">
        ${this._says ? html`<p class="wrong" role="alert">${this._says}</p>` : nothing}
        ${list || this._says ? nothing : html`<uui-loader-bar></uui-loader-bar>`}
        ${
          list?.items.length
            ? html`<section>
                <ul aria-label=${WORDS.title}>
                  ${list.items.map((item) => this.#row(item))}
                </ul>
                ${
                  list.items.length < list.total
                    ? html`<div class="row"><uui-button look="secondary" label=${WORDS.more} @click=${() => this.#read(true)}></uui-button></div>`
                    : nothing
                }
              </section>`
            : nothing
        }
        <p role="status" class=${none ? 'none' : 'quiet'}>${none || hidden || nothing}</p>
      </div>
    </umb-body-layout>`
  }

  static styles = [
    changesStyles,
    css`
      :host {
        display: block;
        max-width: none;
        height: 100%;
        padding: 0;
      }
      .page {
        display: flex;
        flex-direction: column;
        gap: 18px;
        max-width: 1040px;
        margin: 0 auto;
      }
      .bar {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 0 var(--uui-size-layout-1);
      }
      li:first-child {
        border-top: 0;
      }
      .who {
        display: flex;
        flex: 0 0 200px;
        flex-direction: column;
        gap: 2px;
      }
      .left {
        flex: 0 0 110px;
        text-align: right;
      }
      .none {
        padding: 48px 0;
        text-align: center;
      }
    `,
  ]
}

customElements.define('crombolo-recycle-bin-list', CromboloRecycleBinListElement)
