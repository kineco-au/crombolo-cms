/**
 * The Inbox (story 632): pills for what it holds, a list, and the chosen item beside it, read
 * and decided there. What is chosen is in the address. On the live side it holds the live
 * site's form entries and the files it received. docs/workflows.md, "The Inbox".
 */
import { base as root } from './api.js'
import './callout.js'
import { UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user'
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { CREATE_WORKFLOW, designerHref, EDIT_WORKFLOWS, NO_WORKFLOWS } from './approvals-words.js'
import { downloadEntriesCsv, EntriesUnavailable, entriesOverview } from './form-entries-client.js'
import { readItems } from './inbox-client.js'
import { INBOX_CHANGED } from './inbox-count.js'
import {
  chosenIn,
  emptySays,
  INBOX_PAGE,
  INBOX_VIEW,
  inboxHref,
  isTable,
  itemId,
  itemNamed,
  kindWord,
  nextAfter,
  pageOptions,
  pillsFor,
  rowOf,
  SHOWS,
  stateTag,
} from './inbox-model.js'
import { tellProblem } from './live-reads.js'
import { liveSiteState } from './live-site.js'
import { currentSide, holds } from './sides.js'
import { approvalsActive } from './workflow-client.js'
import './inbox-entries-table.js'
import './inbox-item.js'
import './received-files-view.js'
import { personOf } from './person.js'

const READ_ENTRIES = 'Crombolo.FormEntry.Read'

const STATES = [
  ['', 'Any state'],
  ['submitted', 'Waiting'],
  ['approved', 'Approved'],
  ['rejected', 'Rejected'],
]

const when = (at) =>
  new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** Goes to a screen as a click on a link does, without reloading; a modified click still opens a tab. */
function follow(event) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
  event.preventDefault()
  history.pushState(null, '', event.currentTarget.href)
}

export default class CromboloInboxElement extends UmbLitElement {
  static properties = {
    _chosen: { state: true },
    _list: { state: true },
    _message: { state: true },
    _said: { state: true },
    _forms: { state: true },
    _manage: { state: true },
    _workflows: { state: true },
  }

  #side = currentSide()
  #reads = 0
  #mayReadEntries = false

  constructor() {
    super()
    this.consumeContext(UMB_CURRENT_USER_CONTEXT, (user) => {
      this.observe(user?.currentUser, (person) => {
        const may = holds(person)(READ_ENTRIES)
        if (may === this.#mayReadEntries) return
        this.#mayReadEntries = may
        void this.#aboutEntries()
      })
    })
  }

  connectedCallback() {
    super.connectedCallback()
    window.addEventListener(INBOX_CHANGED, this.#changed)
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
    this.#about()
    this.#follow()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener(INBOX_CHANGED, this.#changed)
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
  }

  /** What the entries' filters offer, asked only for whoever may read them: a read that fails leaves it out. */
  async #aboutEntries() {
    const overview = this.#mayReadEntries
      ? await entriesOverview(this.#side).catch(() => undefined)
      : undefined
    this._forms = overview?.forms ?? []
    this._manage = overview?.access?.manage === true
  }

  /** Whether workflows are set up: a read that fails leaves it out. */
  async #about() {
    const active =
      this.#side === 'live' ? undefined : await approvalsActive().catch(() => undefined)
    this._workflows = active?.ok ? active : undefined
  }

  // The live side reads another site, which this one's event says nothing of.
  #changed = () => {
    if (this.#side !== 'live') this.#load()
  }

  #follow = () => {
    if (!/\/section\/inbox(\/|$)/.test(location.pathname) || currentSide() !== this.#side) return
    const chosen = chosenIn(location.pathname, location.search, this.#side)
    // An address the Inbox had before opens the same thing at its own.
    if (!location.pathname.endsWith(`/view/${INBOX_VIEW}`)) {
      history.replaceState(null, '', inboxHref(chosen, this.#side, root()))
      return
    }
    const { item: _was, ...before } = this._chosen ?? {}
    const { item: _is, ...after } = chosen
    this._chosen = chosen
    if (JSON.stringify(before) !== JSON.stringify(after)) this.#load()
  }

  #go(changes, replace = false) {
    const href = inboxHref({ ...this._chosen, ...changes }, this.#side, root())
    if (replace) history.replaceState(null, '', href)
    else history.pushState(null, '', href)
    this.#follow()
  }

  async #load() {
    if (this._chosen.kind === 'received') return
    const read = ++this.#reads
    try {
      const list = await readItems(this._chosen, this.#side)
      if (read !== this.#reads) return
      // The last of a page decided: the page before it.
      if (list.items.length === 0 && this._chosen.page > 1) {
        this.#go({ page: Math.max(1, Math.ceil(list.total / INBOX_PAGE)) }, true)
        return
      }
      this._list = list
      this._message = undefined
      const known = liveSiteState.get()
      if (list.overview && known) liveSiteState.set({ ...known, toReview: list.overview.toReview })
    } catch (error) {
      if (read !== this.#reads) return
      this._message = error.message
      this._list ??= { total: 0, counts: {}, items: [] }
      if (error instanceof EntriesUnavailable && error.problem) tellProblem(this, error.problem)
    }
  }

  /** The item open: the one the address names, else the list's first, shown only where there is room. */
  #open() {
    const { items = [] } = this._list ?? {}
    const named = this._chosen.item
    const item = items.find((each) => itemId(each) === named)
    if (item) return item
    if (named) return { ...itemNamed(named), id: named }
    return isTable(this._chosen) ? undefined : items[0]
  }

  /** The entry stays open, as it is now; once deleted, its list is shown again. */
  async #decidedWhole({ detail }) {
    this._said = `${detail}.`
    if (detail === 'Deleted') this.#go({ item: undefined }, true)
    else await this.renderRoot.querySelector('crombolo-inbox-item')?.reload()
    await this.#load()
  }

  /** Stays open, whether alone or beside its list: nothing was decided. */
  async #tried() {
    this._said = 'Trying again.'
    await this.renderRoot.querySelector('crombolo-inbox-item')?.reload()
    await this.#load()
  }

  async #openRow({ detail }) {
    this.#go({ item: detail })
    await this.updateComplete
    this.renderRoot.querySelector('crombolo-inbox-item')?.focus()
  }

  async #backToTable() {
    const { item } = this._chosen
    this.#go({ item: undefined })
    await this.updateComplete
    const table = this.renderRoot.querySelector('crombolo-inbox-entries-table')
    await table?.updateComplete
    table?.focusRow(item)
  }

  async #decided({ detail }) {
    const open = this.#open()
    const id = open && (open.id ?? itemId(open))
    const next = nextAfter(this._list.items, id)
    const item = this._list.items.find((each) => itemId(each) === next)
    this._said = item ? `${detail}. ${rowOf(item).title} is open.` : `${detail}.`
    this.#go({ item: next }, true)
    await this.#load()
    await this.updateComplete
    this.renderRoot.querySelector('.row[aria-current="true"]')?.focus()
  }

  render() {
    if (!this._chosen) return nothing
    const { kind } = this._chosen
    if (isTable(this._chosen) && this._chosen.item) return this.#whole()
    return html`<div id="inbox" ?data-item=${Boolean(this._chosen.item)}>
      ${this.#bar()}
      <p class="said" role="status">${this._said}</p>
      ${
        kind === 'received'
          ? html`<crombolo-received-files></crombolo-received-files>`
          : html`${kind === 'entry' ? this.#filters() : nothing}${kind === 'approval' ? this.#noWorkflows() : nothing}${this.#items()}`
      }
    </div>`
  }

  /** An entry opened from its form's table, alone on the screen. */
  #whole() {
    return html`<div id="whole">
      <p class="said" role="status">${this._said}</p>
      ${this.#item(this.#open(), true)}
    </div>`
  }

  #item(open, whole = false) {
    return html`<crombolo-inbox-item
      ?whole=${whole}
      .item=${open}
      .side=${this.#side}
      .manage=${this._manage === true}
      @crombolo-tried=${this.#tried}
      @crombolo-decided=${whole ? this.#decidedWhole : this.#decided}
      @crombolo-back=${whole ? this.#backToTable : () => this.#go({ item: undefined })}></crombolo-inbox-item>`
  }

  #bar() {
    const counts = this._list?.counts ?? {}
    const { kind, show } = this._chosen
    return html`<div id="bar">
      <div class="pills" role="group" aria-label="Show">
        ${pillsFor(this.#side, counts).map(
          (pill) => html`<button
            type="button"
            aria-pressed=${pill.kind === kind ? 'true' : 'false'}
            @click=${() => this.#go({ kind: pill.kind, page: 1, item: undefined, form: '', state: '', language: '', sentFrom: '', search: '', includeSpam: '' })}>
            ${pill.label}${pill.count === undefined ? nothing : html` <small>${pill.count}</small>`}
          </button>`,
        )}
      </div>
      ${
        kind === 'received'
          ? nothing
          : html`<div class="shows" role="group" aria-label="Which">
              ${SHOWS.map(
                ([id, label]) => html`<button
                  type="button"
                  aria-pressed=${id === show ? 'true' : 'false'}
                  @click=${() => this.#go({ show: id, state: '', page: 1, item: undefined })}>
                  ${label}
                </button>`,
              )}
            </div>`
      }
      ${
        this._workflows?.mayDesign && this._workflows.workflows > 0
          ? html`<a class="design" href=${designerHref()} @click=${follow}>${EDIT_WORKFLOWS}</a>`
          : nothing
      }
    </div>`
  }

  #filters() {
    const chosen = this._chosen
    const form = chosen.form ?? ''
    const deleted = this._forms?.find((each) => each.key === form)?.deleted
    const set = (name) => (event) =>
      this.#go({ [name]: event.target.value, page: 1, item: undefined })
    const options = (pairs, value) =>
      pairs.map(([id, name]) => ({ value: id, name, selected: id === (value ?? '') }))
    const pages = form ? pageOptions(this._list?.pages ?? [], chosen.sentFrom) : []
    const languages = this._list?.languages ?? []
    return html`<div id="filters">
      <uui-select
        label="Form"
        .options=${options([['', 'All forms'], ...(this._forms ?? []).map((f) => [f.key, f.name])], form)}
        @change=${(event) => this.#go({ form: event.target.value, sentFrom: '', language: '', page: 1, item: undefined })}></uui-select>
      ${
        pages.length > 0
          ? html`<uui-select label="Page" .options=${pages} @change=${set('sentFrom')}></uui-select>`
          : nothing
      }
      ${
        chosen.show === 'you'
          ? nothing
          : html`<uui-select
              label="State"
              .options=${options(
                STATES.filter(([id]) => chosen.show !== 'done' || id !== 'submitted'),
                chosen.state,
              )}
              @change=${set('state')}></uui-select>`
      }
      ${
        languages.length > 1
          ? html`<uui-select
              label="Language"
              .options=${options([['', 'Any language'], ...languages.map((l) => [l, l])], chosen.language)}
              @change=${set('language')}></uui-select>`
          : nothing
      }
      <uui-input
        label="Search the answers"
        placeholder="Search the answers"
        .value=${chosen.search ?? ''}
        @change=${set('search')}></uui-input>
      <uui-toggle
        label="Include spam"
        ?checked=${chosen.includeSpam === 'true'}
        @change=${(event) => this.#go({ includeSpam: event.target.checked ? 'true' : '', page: 1, item: undefined })}></uui-toggle>
      ${
        form && !deleted
          ? html`<uui-button class="csv" look="outline" label="Export CSV" @click=${() => this.#csv(form)}></uui-button>`
          : nothing
      }
    </div>`
  }

  async #csv(form) {
    try {
      await downloadEntriesCsv(form, this.#side)
    } catch (error) {
      this._message = error.message
    }
  }

  #items() {
    if (!this._list) return html`<uui-loader></uui-loader>`
    const { items, total } = this._list
    const open = this.#open()
    if (isTable(this._chosen)) return this.#table()
    return html`
      ${this._message ? html`<p class="problem" role="alert">${this._message}</p>` : nothing}
      ${
        items.length === 0 && !open
          ? this.#empty()
          : html`<div id="split">
              <div id="list">
                <ul>${repeat(items, itemId, (item) => this.#row(item, open))}</ul>
                ${items.length === 0 ? html`<p class="empty">${emptySays(this._chosen)}</p>` : nothing}
                ${this.#pages(total)}
              </div>
              ${this.#item(open)}
            </div>`
      }`
  }

  #pages(total) {
    const pages = Math.ceil(total / INBOX_PAGE)
    if (pages < 2) return nothing
    return html`<uui-pagination
      .current=${this._chosen.page}
      .total=${pages}
      @change=${(event) => this.#go({ page: event.target.current, item: undefined })}></uui-pagination>`
  }

  #table() {
    const { items, total, columns } = this._list
    const { form } = this._chosen
    // The list as it was before a form was chosen has none of its columns.
    if (!columns && items.length > 0 && !this._message) return html`<uui-loader></uui-loader>`
    return html`
      ${this._message ? html`<p class="problem" role="alert">${this._message}</p>` : nothing}
      ${
        items.length === 0
          ? this.#empty()
          : html`<crombolo-inbox-entries-table
                .items=${items}
                .columns=${columns ?? []}
                .label=${items[0].form?.name ?? form}
                .hrefOf=${(id) => inboxHref({ ...this._chosen, item: id }, this.#side, root())}
                @crombolo-open=${this.#openRow}></crombolo-inbox-entries-table>
              ${this.#pages(total)}`
      }`
  }

  #empty() {
    return html`<div class="empty"><p>${emptySays(this._chosen)}</p></div>`
  }

  #noWorkflows() {
    if (this._workflows?.workflows !== 0) return nothing
    return html`<crombolo-callout kind="info">
      <p class="none">
        ${NO_WORKFLOWS}${
          this._workflows.mayDesign
            ? html`. <a href=${designerHref()} @click=${follow}>${CREATE_WORKFLOW}</a>`
            : nothing
        }
      </p>
    </crombolo-callout>`
  }

  #row(item, open) {
    const row = rowOf(item)
    const tag = stateTag(item)
    const id = itemId(item)
    const current = open === item
    return html`<li>
      <button
        type="button"
        class="row"
        aria-current=${current ? 'true' : 'false'}
        @click=${() => this.#go({ item: id })}>
        <span class="meta"><span>${kindWord(item.kind)}</span><time datetime=${item.at}>${when(item.at)}</time></span>
        <strong>${row.title}</strong>
        <span class="says">${row.says}</span>
        <span class="meta">
          <span class="who">${row.who ? personOf(row.who) : nothing}</span>
          <span>
            ${item.spam ? html`<uui-tag color="danger" look="secondary">Spam</uui-tag>` : nothing}
            ${
              tag && this._chosen.show !== 'you'
                ? html`<uui-tag color=${tag[0]} look="secondary">${tag[1]}</uui-tag>`
                : nothing
            }
          </span>
        </span>
      </button>
    </li>`
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
      container-type: inline-size;
    }
    #inbox {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-4);
      min-height: 100%;
      padding: var(--uui-size-layout-1);
      box-sizing: border-box;
    }
    #whole {
      position: relative;
      display: flex;
      flex-direction: column;
      min-height: 100%;
    }
    #bar,
    #filters {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-4);
    }
    .pills {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-2);
    }
    .pills button,
    .shows button {
      min-height: 36px;
      padding: 0 var(--uui-size-space-5);
      border: 1px solid var(--uui-color-border);
      border-radius: 999px;
      background: var(--uui-color-surface);
      color: var(--uui-color-text);
      font: inherit;
      cursor: pointer;
    }
    .pills button:hover,
    .shows button:hover {
      background: var(--uui-color-surface-emphasis);
    }
    .pills button[aria-pressed='true'] {
      border-color: var(--uui-color-current);
      background: var(--uui-color-current);
      color: var(--uui-color-current-contrast);
      font-weight: 700;
    }
    .shows {
      display: flex;
      margin-left: auto;
      padding: 2px;
      border: 1px solid var(--uui-color-border);
      border-radius: 999px;
      background: var(--uui-color-surface);
    }
    .shows button {
      min-height: 32px;
      border: 0;
    }
    .shows button[aria-pressed='true'] {
      background: var(--uui-color-current);
      color: var(--uui-color-current-contrast);
      font-weight: 700;
    }
    button:focus-visible {
      outline: 2px solid var(--uui-color-focus);
      outline-offset: 1px;
    }
    .csv {
      margin-left: auto;
    }
    .said {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: 0;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .problem {
      margin: 0;
      color: var(--uui-color-danger-standalone);
    }
    #split {
      flex: 1;
      display: grid;
      grid-template-columns: minmax(280px, 2fr) 3fr;
      align-items: stretch;
      background: var(--uui-color-surface);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
    }
    #list {
      min-width: 0;
      border-right: 1px solid var(--uui-color-border);
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      border-bottom: 1px solid var(--uui-color-divider);
    }
    .row {
      display: flex;
      flex-direction: column;
      gap: 2px;
      width: 100%;
      padding: var(--uui-size-space-4) var(--uui-size-space-5);
      border: 0;
      background: none;
      color: var(--uui-color-text);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .row:hover {
      background: var(--uui-color-surface-emphasis);
    }
    .row:focus-visible {
      outline-offset: -2px;
    }
    .row[aria-current='true'] {
      background: var(--crombolo-terracotta-tint, var(--uui-color-surface-alt));
      box-shadow: inset 3px 0 0 var(--uui-color-current);
    }
    .meta {
      display: flex;
      justify-content: space-between;
      gap: var(--uui-size-space-3);
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }
    .says {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .empty {
      padding: var(--uui-size-space-5);
    }
    div.empty {
      background: var(--uui-color-surface);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
    }
    .empty p,
    .none {
      margin: 0;
    }
    uui-pagination {
      display: block;
      padding: var(--uui-size-space-4);
    }
    crombolo-inbox-entries-table + uui-pagination {
      align-self: center;
    }
    a {
      color: var(--uui-color-interactive-emphasis);
    }
    @container (max-width: 940px) {
      #split {
        grid-template-columns: 1fr;
      }
      #list {
        border-right: 0;
      }
      #inbox[data-item] #list,
      #inbox:not([data-item]) crombolo-inbox-item {
        display: none;
      }
    }
  `
}

customElements.define('crombolo-inbox', CromboloInboxElement)

export { CromboloInboxElement as element }
