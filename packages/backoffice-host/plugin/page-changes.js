/**
 * Story 675: the Changes list on a page's Info tab, below General: each workspace merged into
 * the page and each save or publish made in Main, newest first, five a page. Each starts
 * folded, so the list reads only headings; opening one reads its fields, before and after,
 * and a merge's *Comments* reads the threads it kept. *See changes* opens the full
 * comparison. Registered by `history-views.js`; the words come from `page-changes-model.js`.
 */
import { UMB_DOCUMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/document'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { placeOf } from './comments-model.js'
import { comparisonStyles, comparisonTables } from './comparison.js'
import { pageDialog } from './dialog-styles.js'
import { pageChange, pageChangeComments, pageChanges } from './history-client.js'
import {
  CHANGES_PAGE,
  changeCounts,
  changeGroups,
  changeLine,
  changeRows,
  changeTitle,
  pageNumbers,
  tabLabel,
  CHANGES_WORDS as W,
} from './page-changes-model.js'

const when = (at) =>
  new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export default class CromboloPageChangesElement extends UmbLitElement {
  static properties = {
    _list: { state: true },
    _page: { state: true },
    _open: { state: true },
    _full: { state: true },
    _talk: { state: true },
    _tab: { state: true },
    _said: { state: true },
  }

  #key
  #reads = 0

  constructor() {
    super()
    this.#reset()
    this.consumeContext(UMB_DOCUMENT_WORKSPACE_CONTEXT, (context) => {
      this.observe(context?.unique, (unique) => {
        if (!unique || unique === this.#key) return
        this.#key = unique
        this.#reset()
        this.#read(0)
      })
    })
  }

  #reset() {
    this._list = undefined
    this._page = 0
    this._open = new Set()
    this._full = new Map()
    this._talk = new Map()
    this._tab = new Map()
    this._said = ''
  }

  async #read(page) {
    const key = this.#key
    const read = ++this.#reads
    const answer = await pageChanges(key, page * CHANGES_PAGE, CHANGES_PAGE)
    if (read !== this.#reads || key !== this.#key) return
    this._page = page
    this._open = new Set()
    if (answer.ok) this._list = answer
    else this._said = answer.message ?? ''
  }

  async #flip(change) {
    const open = new Set(this._open)
    if (open.has(change.id)) open.delete(change.id)
    else open.add(change.id)
    this._open = open
    if (!open.has(change.id) || this._full.has(change.id)) return
    const answer = await pageChange(this.#key, change.id)
    this._full = new Map(this._full).set(change.id, answer)
  }

  async #show(change, tab) {
    this._tab = new Map(this._tab).set(change.id, tab)
    if (tab !== 'comments' || this._talk.has(change.id)) return
    const answer = await pageChangeComments(this.#key, change.id)
    this._talk = new Map(this._talk).set(change.id, answer)
  }

  #seeChanges(change, full) {
    const tables = document.createElement('crombolo-change-comparison')
    tables.full = full
    pageDialog(changeTitle(change), [tables], 'crombolo-change-comparison-dialog')
  }

  #fields(change, full) {
    if (!full) return html`<uui-loader></uui-loader>`
    if (!full.ok) return html`<p class="said" role="alert">${full.message}</p>`
    const rows = changeRows(full, when)
    return html`<dl class="fields">
        ${rows.map(
          (row) => html`<div class="field">
            <dt>${row.what}</dt>
            <dd>${row.was ? html`<del>${row.was}</del> → ` : nothing}${row.now}</dd>
          </div>`,
        )}
      </dl>
      <button type="button" class="link see" @click=${() => this.#seeChanges(change, full)}>
        ${W.seeChanges}
      </button>`
  }

  #comments(change) {
    const talk = this._talk.get(change.id)
    if (!talk) return html`<uui-loader></uui-loader>`
    if (!talk.ok) return html`<p class="said" role="alert">${talk.message}</p>`
    return html`<ol class="threads">
      ${talk.threads.map(
        (thread) => html`<li class="thread">
          <span class="on">
            <strong>${placeOf(thread)}</strong>
            ${thread.resolved ? html`<uui-tag look="secondary">${W.resolved}</uui-tag>` : nothing}
          </span>
          ${thread.comments.map(
            (comment) => html`<div class="comment">
              <strong>${comment.author.name}</strong>
              <time datetime=${comment.at}>${when(comment.at)}</time>
              <p>${comment.text}</p>
            </div>`,
          )}
        </li>`,
      )}
    </ol>`
  }

  #change(change) {
    const open = this._open.has(change.id)
    const full = this._full.get(change.id)
    const merge = change.kind === 'merge'
    const tab = merge ? (this._tab.get(change.id) ?? 'changes') : 'changes'
    const title = changeTitle(change)
    return html`<section class="change" aria-label=${title}>
      <h3>
        <button type="button" class="head" aria-expanded=${open ? 'true' : 'false'} @click=${() => this.#flip(change)}>
          <span class="title">
            <span class="name">${title}</span>
            <span class="line">${changeLine(change, when)}</span>
          </span>
          <span class="counts">
            ${changeCounts(change)}
            <uui-symbol-expand ?open=${open}></uui-symbol-expand>
          </span>
        </button>
      </h3>
      ${
        open
          ? html`${
              merge
                ? html`<uui-tab-group>
                    <uui-tab
                      label=${tabLabel('Changes', change.changes)}
                      ?active=${tab === 'changes'}
                      @click=${() => this.#show(change, 'changes')}
                    >${tabLabel('Changes', change.changes)}</uui-tab>
                    <uui-tab
                      label=${tabLabel('Comments', change.comments)}
                      ?active=${tab === 'comments'}
                      @click=${() => this.#show(change, 'comments')}
                    >${tabLabel('Comments', change.comments)}</uui-tab>
                  </uui-tab-group>`
                : nothing
            }
            <div class="body">
              ${tab === 'comments' ? this.#comments(change) : this.#fields(change, full)}
            </div>`
          : nothing
      }
    </section>`
  }

  #pages() {
    const numbers = pageNumbers(this._list.total)
    if (numbers.length < 2) return nothing
    const last = numbers.length - 1
    return html`<nav class="pages" aria-label="Pages">
      <uui-button
        compact
        look="outline"
        label=${W.previous}
        ?disabled=${this._page === 0}
        @click=${() => this.#read(this._page - 1)}
      >‹</uui-button>
      ${numbers.map(
        (n) => html`<uui-button
          compact
          look=${n - 1 === this._page ? 'primary' : 'outline'}
          label=${String(n)}
          aria-current=${n - 1 === this._page ? 'page' : 'false'}
          @click=${() => this.#read(n - 1)}
        >${n}</uui-button>`,
      )}
      <uui-button
        compact
        look="outline"
        label=${W.next}
        ?disabled=${this._page === last}
        @click=${() => this.#read(this._page + 1)}
      >›</uui-button>
    </nav>`
  }

  render() {
    if (this._said) return html`<p class="said" role="alert">${this._said}</p>`
    if (!this._list || this._list.total === 0) return nothing
    return html`<h2>${W.heading}</h2>
      ${this._list.items.map((change) => this.#change(change))} ${this.#pages()}`
  }

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-4);
    }
    h2 {
      margin: 0;
      font-size: var(--uui-type-h5-size);
    }
    h3 {
      margin: 0;
      font-size: inherit;
      font-weight: inherit;
    }
    .change {
      background: var(--uui-color-surface);
      border-radius: var(--uui-border-radius);
      box-shadow: var(--uui-shadow-depth-1);
    }
    .head {
      display: flex;
      width: 100%;
      align-items: center;
      justify-content: space-between;
      gap: var(--uui-size-space-4);
      min-height: 64px;
      padding: var(--uui-size-space-3) var(--uui-size-space-5);
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .head:focus-visible {
      outline: 2px solid var(--uui-color-focus);
    }
    .title {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .name {
      font-weight: 700;
    }
    .line,
    .counts {
      color: var(--uui-color-text-alt);
    }
    .counts {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
      white-space: nowrap;
    }
    uui-tab-group {
      padding: 0 var(--uui-size-space-5);
      border-bottom: 1px solid var(--uui-color-divider);
    }
    .body {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-4) var(--uui-size-space-5);
    }
    .fields {
      margin: 0;
      border: 1px solid var(--uui-color-divider);
      border-radius: var(--uui-border-radius);
    }
    .field {
      display: grid;
      grid-template-columns: minmax(120px, 1fr) 3fr;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-2) var(--uui-size-space-4);
    }
    .field + .field {
      border-top: 1px solid var(--uui-color-divider);
    }
    dt {
      font-weight: 700;
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    del {
      color: var(--uui-color-text-alt);
    }
    .link {
      padding: 0;
      border: 0;
      background: none;
      color: var(--uui-color-interactive);
      font: inherit;
      cursor: pointer;
    }
    .link:hover {
      color: var(--uui-color-interactive-emphasis);
      text-decoration: underline;
    }
    .link:focus-visible {
      outline: 2px solid var(--uui-color-focus);
    }
    .see {
      align-self: flex-end;
      min-height: 44px;
    }
    .threads {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .thread {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-2);
      padding: var(--uui-size-space-3) var(--uui-size-space-4);
      border: 1px solid var(--uui-color-divider);
      border-radius: var(--uui-border-radius);
    }
    .on {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
    }
    .comment p {
      margin: 0;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    time {
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }
    .pages {
      display: flex;
      justify-content: center;
      gap: var(--uui-size-space-1);
    }
    .said {
      color: var(--uui-color-danger-standalone);
    }
  `
}

/** The full comparison a change's *See changes* opens: a table a language. */
class CromboloChangeComparisonElement extends UmbLitElement {
  static properties = { full: { attribute: false } }

  render() {
    if (!this.full) return nothing
    const groups = changeGroups(this.full)
    return comparisonTables(groups, {
      before: this.full.fromAt ? when(this.full.fromAt) : '',
      after: when(this.full.toAt),
      varies: groups.length > 1,
    })
  }

  static styles = comparisonStyles
}

customElements.define('crombolo-page-changes', CromboloPageChangesElement)
customElements.define('crombolo-change-comparison', CromboloChangeComparisonElement)
