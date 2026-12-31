/** Story 1149: what waits to be published, what is scheduled and what was published, as one list. */
import { UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user'
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { changesApi } from './changes-client.js'
import {
  changeRow,
  listSections,
  moreToShow,
  PAGE,
  CHANGES_WORDS as WORDS,
} from './changes-list-model.js'
import { changesStyles } from './changes-styles.js'
import { INBOX_CHANGED } from './inbox-count.js'
import { tagged } from './release-parts.js'
import { colourOf, WORKSPACES_CHANGED } from './workspace-client.js'
import { longMoment } from './workspace-go-live-model.js'
import { changeAddress, workspaceAddress } from './workspaces-state.js'

const READ_AGAIN = [WORKSPACES_CHANGED, INBOX_CHANGED]

export class CromboloChangesListElement extends UmbLitElement {
  static properties = {
    _waiting: { state: true },
    _scheduled: { state: true },
    _published: { state: true },
    _me: { state: true },
    _says: { state: true },
  }

  #reads = 0
  #shown = PAGE
  #again = () => this.#read()

  constructor() {
    super()
    this._says = ''
    this.consumeContext(UMB_CURRENT_USER_CONTEXT, (user) => {
      this.observe(user?.currentUser, (person) => {
        this._me = person?.unique
      })
    })
  }

  connectedCallback() {
    super.connectedCallback()
    for (const event of READ_AGAIN) window.addEventListener(event, this.#again)
    this.#read()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    for (const event of READ_AGAIN) window.removeEventListener(event, this.#again)
  }

  async #read() {
    const read = ++this.#reads
    try {
      const [open, missed, scheduled, published] = await Promise.all([
        changesApi.waiting('open'),
        changesApi.waiting('not-published'),
        changesApi.waiting('scheduled'),
        changesApi.published(0, this.#shown),
      ])
      if (read !== this.#reads) return
      this._waiting = open
      this._scheduled = [...missed, ...scheduled]
      this._published = published
      this._says = ''
    } catch (error) {
      if (read === this.#reads) this._says = error.message
    }
  }

  /** The next of those published; read from the first, as more may have been since. */
  #more() {
    this.#shown += PAGE
    return this.#read()
  }

  #row(change) {
    const row = changeRow(change, { me: this._me })
    const { opens } = row
    const name = html`${row.colourOf ? html`<span class="dot" style=${`background:${colourOf(row.colourOf)}`}></span>` : nothing}${row.name}`
    return html`<li>
      <span class="words">
        ${
          opens
            ? html`<a class="name" href=${opens.workspace ? workspaceAddress(opens.workspace) : changeAddress(opens.change)}>${name}</a>`
            : html`<strong class="name">${name}</strong>`
        }
        <span class="quiet">${row.about}</span>
      </span>
      ${row.time ? html`<time class="at" datetime=${row.time.iso} title=${longMoment(row.time.iso)}>${row.time.says}</time>` : nothing}
      ${row.tag ? tagged(row.tag) : nothing}
    </li>`
  }

  render() {
    const ready = this._waiting && this._scheduled && this._published
    const sections = ready
      ? listSections({
          waiting: this._waiting,
          scheduled: this._scheduled,
          published: this._published.items,
        })
      : []
    return html`<h1>${WORDS.title}</h1>
      ${this._says ? html`<p class="wrong" role="alert">${this._says}</p>` : nothing}
      ${ready && sections.length === 0 ? html`<section><p class="row">${WORDS.none}</p></section>` : nothing}
      ${sections.map(
        ({ id, title, rows }) => html`<section aria-labelledby=${id}>
          <h2 id=${id}>${title}</h2>
          <ul>
            ${rows.map((change) => this.#row(change))}
          </ul>
          ${
            id === 'published' && moreToShow(this._published)
              ? html`<div class="row"><uui-button look="secondary" label=${WORDS.more} @click=${() => this.#more()}></uui-button></div>`
              : nothing
          }
        </section>`,
      )}`
  }

  static styles = changesStyles
}

customElements.define('crombolo-changes-list', CromboloChangesListElement)
