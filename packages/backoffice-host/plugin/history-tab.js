/**
 * The History tab of a page or a Library item (story 592): its versions, the merges into it
 * (story 714), the saves cleanup removed and what was done without a version, newest first,
 * five a page, in one language or all; the one chosen compared word by word with the version
 * before it or another, and for a merge the comments it kept. Restoring it, whole, in one
 * language, or the properties ticked, as the draft or in the workspace, is in the bar at the foot (`history-bar.js`).
 * The workings are in `history-model.js`.
 */
import { UMB_DOCUMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/document'
import { UMB_ELEMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/element'
import { UmbElementMixin } from '@umbraco-cms/backoffice/element-api'
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { ask } from './ask.js'
import { placeOf } from './comments-model.js'
import { comparisonStyles, comparisonTables } from './comparison.js'
import { hideBar, showBar } from './history-bar.js'
import {
  compareVersions,
  itemHistory,
  mergeComments,
  restorePlan,
  restoreVersion,
} from './history-client.js'
import {
  comparedWith,
  compareGroups,
  firstPick,
  historyWords,
  inOrder,
  languageName,
  PAGE_SIZE,
  pendingChanges,
  restoreActions,
  restoreBody,
  restoreNotes,
  timeline,
  when,
} from './history-model.js'
import { historyPages } from './history-pages.js'
import { personIcon } from './person.js'
import { tabWorkspace } from './workspace-client.js'
import { changeAddress } from './workspaces-state.js'

export default class CromboloHistoryTabElement extends UmbElementMixin(LitElement) {
  static properties = {
    _key: { state: true },
    _history: { state: true },
    _entries: { state: true },
    _show: { state: true },
    _page: { state: true },
    _picked: { state: true },
    _against: { state: true },
    _compared: { state: true },
    _talk: { state: true },
    _ticked: { state: true },
    _message: { state: true },
    _busy: { state: true },
  }

  #workspace
  #words = historyWords(false)
  #started = false
  #asked = 0
  #compares = 0

  constructor() {
    super()
    this._show = 'all'
    this._page = 0
    this._entries = []
    this._ticked = []
    for (const token of [UMB_DOCUMENT_WORKSPACE_CONTEXT, UMB_ELEMENT_WORKSPACE_CONTEXT])
      this.consumeContext(token, (context) => {
        if (!context) return
        this.#workspace = context
        this.observe(context.unique, (unique) => {
          if (!unique || unique === this._key) return
          this._key = unique
          this._history = undefined
          this._entries = []
          this._talk = undefined
          this._picked = undefined
          this._page = 0
          this.#load()
        })
        // Starts at the language the workspace has open.
        if (context.splitView?.firstActiveVariantInfo)
          this.observe(context.splitView.firstActiveVariantInfo, (variant) => {
            if (!variant?.culture || this.#started) return
            this.#started = true
            this._show = variant.culture
            if (this._key) this.#load()
          })
      })
  }

  connectedCallback() {
    super.connectedCallback()
    this.requestUpdate()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    hideBar(this)
  }

  updated() {
    if (!this.isConnected || !this._key) return
    const actions = restoreActions(this.#pickedEntry(), {
      show: this._show,
      varies: this._history?.varies,
      languages: this._history?.languages ?? [],
      ticked: this._ticked,
      busy: this._busy,
      words: this.#words,
    }).map(({ scope, ...action }) => ({ ...action, run: () => this.#restore(scope) }))
    showBar(this, this._key, actions)
  }

  async #load() {
    const asked = ++this.#asked
    const answer = await itemHistory(this._key, this._show)
    if (asked !== this.#asked) return
    if (!answer.ok) {
      this._message = answer.message
      return
    }
    if (!answer.varies) this._show = 'all'
    this._history = answer
    this.#words = historyWords(Boolean(tabWorkspace()))
    this._entries = timeline(answer, this._show)
    this._page = Math.min(this._page, Math.max(0, Math.ceil(this._entries.length / PAGE_SIZE) - 1))
    this._picked = (this.#pickedEntry() ?? firstPick(this._entries))?.id
    this._against = undefined
    await this.#compare()
  }

  async #compare() {
    const asked = ++this.#compares
    this._ticked = []
    this._compared = undefined
    this._message = undefined
    const sides = this.#sides()
    if (!sides) return
    const answer = await compareVersions(this._key, sides.older.version, sides.to, this._show)
    if (asked !== this.#compares) return
    if (answer.ok) this._compared = answer
    else this._message = answer.message
  }

  #pickedEntry() {
    return this._entries.find((e) => e.id === this._picked)
  }

  /** The two versions compared, and what else could be; undefined with nothing to compare. */
  #sides() {
    const picked = this.#pickedEntry()
    if (!picked?.version || (picked.draft && picked.type === 'version')) return undefined
    const { sides, first } = comparedWith(this._entries, picked, this.#words)
    const against = this._against ?? first
    const other = sides.find((s) => s.version === against)
    return { ...inOrder(picked, other, this.#words), others: sides, against }
  }

  #pick(id) {
    if (id === this._picked) return
    this._picked = id
    this._against = undefined
    this.#compare()
  }

  async #readComments() {
    const picked = this.#pickedEntry()
    if (picked?.type !== 'published-workspace' || this._talk?.id === picked.id) return
    this._talk = { id: picked.id }
    const answer = await mergeComments(this._key, picked.id.slice('workspace-'.length))
    if (this._talk?.id === picked.id) this._talk = { id: picked.id, answer }
  }

  #showLanguage(event) {
    this.#started = true
    this._show = event.target.value
    this._picked = undefined
    this._page = 0
    this.#load()
  }

  #tick(id, on) {
    this._ticked = on ? [...this._ticked, id] : this._ticked.filter((t) => t !== id)
  }

  async #restore(scope) {
    const history = this._history
    const entry = this.#pickedEntry()
    const words = this.#words
    if (!history || !entry?.version) return
    const body = restoreBody({
      ticked: scope === 'ticked' ? this._ticked : [],
      show: scope === 'all' ? 'all' : this._show,
    })
    const what = body.properties
      ? `${body.properties.length} ${body.properties.length === 1 ? 'property' : 'properties'}`
      : body.cultures
        ? languageName(history.languages, body.cultures[0])
        : history.varies
          ? 'all languages'
          : 'this version'
    this._busy = true
    const plan = await restorePlan(entry.version, body)
    this._busy = false
    if (!plan.ok) {
      this._message = plan.message ?? plan.title
      return
    }
    const pending = pendingChanges(history, body)
    const notes = restoreNotes(plan, history.languages)
    if (pending.length > 0 || notes.length > 0) {
      const lines = pending.map((p) => `${p.names}, saved ${p.when} by ${p.who}`).join('. ')
      const go = await ask(this, {
        headline: words.asks(what, entry.when),
        content: html`${
          pending.length > 0 ? html`<p>${words.replaces(lines)}</p>` : nothing
        }${notes.map((note) => html`<p>${note}</p>`)}`,
        confirmLabel: pending.length > 0 ? words.replace : 'Restore',
        color: 'positive',
      })
      if (!go) return
    }
    this._busy = true
    const answer = await restoreVersion(entry.version, body)
    this._busy = false
    if (!answer.ok) {
      this._message = answer.message
      return
    }
    await this.#workspace?.reload?.()
    this._picked = undefined
    this._page = 0
    await this.#load()
  }

  willUpdate(changed) {
    if (changed.has('_picked')) this.#readComments()
  }

  render() {
    if (this._message && !this._history) return html`<uui-box><p>${this._message}</p></uui-box>`
    const history = this._history
    if (!history) return html`<uui-loader-bar></uui-loader-bar>`
    const from = this._page * PAGE_SIZE
    return html`<div class="tab">
      <section class="list" aria-label="Versions">
        ${history.varies ? this.#languagePicker(history) : nothing}
        ${
          this._entries.length === 0
            ? html`<p class="none">No changes${this._show === 'all' ? '' : ` in ${this.#showName()}`}.</p>`
            : html`<ol>${this._entries.slice(from, from + PAGE_SIZE).map((e) => this.#entry(e))}</ol>`
        }
        ${historyPages(this._entries.length, this._page, (page) => {
          this._page = page
        })}
      </section>
      <section class="compare" aria-label="Compare">${this.#panel(history)}</section>
    </div>`
  }

  #showName() {
    if (this._show === 'shared') return 'shared properties'
    return languageName(this._history.languages, this._show)
  }

  #languagePicker(history) {
    return html`<label class="show"
      >Show
      <uui-select
        label="Show"
        .options=${[
          { name: 'All languages', value: 'all', selected: this._show === 'all' },
          { name: 'Shared by all languages', value: 'shared', selected: this._show === 'shared' },
          ...history.languages.map((l) => ({
            name: l.name,
            value: l.culture,
            selected: l.culture.toLowerCase() === this._show.toLowerCase(),
          })),
        ]}
        @change=${this.#showLanguage}
      ></uui-select
    ></label>`
  }

  /** Whoever did it; nothing in its place for the site itself. */
  #icon(e) {
    return e.by ? personIcon(e.by) : html`<span></span>`
  }

  #entry(e) {
    const changes = e.changes?.length
      ? html`${e.changes.map(
          (c) =>
            html`<span class="changes">${c.language ? html`<b>${c.language}:</b> ` : nothing}${c.names}</span>`,
        )}`
      : nothing
    if (e.type === 'event')
      return html`<li class="event">
        ${this.#icon(e)}
        <span><b>${e.text}</b>${e.detail ? ` · ${e.detail}` : ''}<br />${e.when} · ${e.who}</span>
      </li>`
    if (e.type === 'record')
      return html`<li class="record">${this.#icon(e)}<span>${e.when} · ${e.who}${changes}</span></li>`
    const selected = e.id === this._picked
    return html`<li>
      <button
        type="button"
        class="version ${selected ? 'selected' : ''}"
        aria-pressed=${selected}
        @click=${() => this.#pick(e.id)}
      >
        ${this.#icon(e)}
        <span class="words"
          ><span class="title">${e.title}</span>
        <span class="line">${e.line}</span>
        <span class="tags"
          >${e.where ? html`<uui-tag look="secondary">${e.where}</uui-tag>` : nothing}
          ${e.goesLive ? html`<uui-tag look="secondary">Goes live ${e.goesLive}</uui-tag>` : nothing}
          ${e.draft ? html`<uui-tag look="secondary">${this.#words.tag}</uui-tag>` : nothing}
          ${e.live ? html`<uui-tag color="positive">${e.live}</uui-tag>` : nothing}</span
        >
        ${changes}</span>
      </button>
      ${e.change ? html`<a class="to-change" href=${changeAddress(e.change)}>See the change</a>` : nothing}
    </li>`
  }

  #panel(history) {
    const picked = this.#pickedEntry()
    if (!picked) return nothing
    const merge = picked.type === 'published-workspace'
    return html`<header>
        ${picked.by ? personIcon(picked.by) : nothing}
        <div>
        <h2>${picked.title}</h2>
        <span class="line"
          >${picked.line}${picked.goesLive ? ` · goes live ${picked.goesLive}` : ''}</span
        ></div>
      </header>
      ${this._message ? html`<p class="refused" role="alert">${this._message}</p>` : nothing}
      ${
        picked.draft && !merge
          ? html`<p class="none part">${this.#words.chosen}</p>`
          : this.#changes(history, picked)
      }
      ${merge ? this.#comments(picked) : nothing}`
  }

  #changes(history, picked) {
    const sides = this.#sides()
    if (!sides)
      return html`<div class="part">
        <h3>Changes</h3>
        <p class="none">${picked.cleaned ? 'No longer kept.' : 'No differences.'}</p>
      </div>`
    const groups = this._compared ? compareGroups(this._compared, history.languages) : []
    const restorable = !picked.draft
    return html`<div class="part">
      <div class="head">
        <h3>Changes</h3>
        <label class="with"
          >Compared with
          <uui-select
            label="Compared with"
            .options=${sides.others.map((s) => ({
              name: s.name,
              value: s.version,
              selected: s.version === sides.against,
            }))}
            @change=${(event) => {
              this._against = event.target.value || undefined
              this.#compare()
            }}
          ></uui-select>
        </label>
      </div>
      ${this._compared && groups.length === 0 ? html`<p class="none">No differences.</p>` : nothing}
      ${comparisonTables(groups, {
        before: sides.older.name,
        after: sides.newer.name,
        varies: history.varies,
        named: (row) =>
          restorable
            ? html`<uui-checkbox
                label=${row.name}
                ?checked=${this._ticked.includes(row.id)}
                @change=${(event) => this.#tick(row.id, event.target.checked)}
                >${row.name}</uui-checkbox
              >`
            : undefined,
      })}
    </div>`
  }

  #comments(picked) {
    const answer = this._talk?.id === picked.id ? this._talk.answer : undefined
    const threads = answer?.threads ?? []
    return html`<div class="part comments">
      <h3>Comments</h3>
      ${
        !answer
          ? html`<uui-loader></uui-loader>`
          : !answer.ok
            ? html`<p class="refused" role="alert">${answer.message}</p>`
            : threads.length === 0
              ? html`<p class="none">No comments.</p>`
              : html`<ol>
                  ${threads.map(
                    (thread) => html`<li class="thread">
                      <span class="on">
                        <strong>${thread.property ? placeOf(thread) : 'Page'}</strong>
                        ${thread.rejection ? html`<uui-tag look="secondary" color="danger">Rejected</uui-tag>` : nothing}
                        ${thread.resolved ? html`<uui-tag look="secondary">Resolved</uui-tag>` : nothing}
                      </span>
                      ${thread.comments.map(
                        (comment) => html`<div class="comment">
                          ${personIcon(comment.author)}
                          <div>
                            <strong>${comment.author.name}</strong>
                            <time datetime=${comment.at}>${when(comment.at)}</time>
                            <p>${comment.text}</p>
                          </div>
                        </div>`,
                      )}
                    </li>`,
                  )}
                </ol>`
      }
    </div>`
  }

  static styles = [
    comparisonStyles,
    historyPages.styles,
    css`
    :host {
      display: block;
      padding: var(--uui-size-layout-1);
    }
    .tab {
      display: grid;
      grid-template-columns: minmax(280px, 440px) minmax(0, 1fr);
      gap: var(--uui-size-layout-1);
      align-items: start;
    }
    .list,
    .compare {
      min-width: 0;
      background: var(--uui-color-surface);
      border: 1px solid var(--uui-color-divider);
      border-radius: var(--uui-border-radius);
    }
    .list {
      padding: var(--uui-size-space-4);
    }
    header {
      display: flex;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-5);
    }
    .part {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-4);
      padding: var(--uui-size-space-5);
      border-top: 1px solid var(--uui-color-divider);
    }
    h2,
    h3,
    p {
      margin: 0;
    }
    h2 {
      font-size: var(--uui-type-h5-size);
    }
    h3 {
      font-size: var(--uui-type-default-size);
    }
    .show {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3);
      margin-bottom: var(--uui-size-space-4);
    }
    ol {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-2);
    }
    .to-change {
      display: inline-block;
      padding: 0 var(--uui-size-space-3) var(--uui-size-space-3);
      color: var(--uui-color-interactive);
      font-size: var(--uui-type-small-size);
    }
    .version {
      all: unset;
      box-sizing: border-box;
      width: 100%;
      display: grid;
      grid-template-columns: 32px minmax(0, 1fr);
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-3);
      border: 2px solid transparent;
      border-radius: var(--uui-border-radius);
      cursor: pointer;
    }
    .version:hover {
      background: var(--uui-color-surface-emphasis);
    }
    .version:focus-visible {
      outline: 2px solid var(--uui-color-focus);
    }
    .version.selected {
      border-color: var(--uui-color-selected);
      background: var(--uui-color-surface-alt);
    }
    .version .words {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .title {
      font-weight: 700;
    }
    .tags {
      display: flex;
      gap: var(--uui-size-space-2);
    }
    .line {
      color: var(--uui-color-text-alt);
    }
    .version .line,
    .changes,
    .record,
    .event {
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }
    .record,
    .event {
      padding: var(--uui-size-space-2) var(--uui-size-space-3);
      display: grid;
      grid-template-columns: 32px minmax(0, 1fr);
      gap: var(--uui-size-space-3);
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--uui-size-space-3) var(--uui-size-space-5);
      flex-wrap: wrap;
    }
    .with {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3);
      flex-wrap: wrap;
    }
    .thread {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-4);
      border: 1px solid var(--uui-color-divider);
      border-radius: var(--uui-border-radius);
    }
    .on {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3);
    }
    .comment {
      display: grid;
      grid-template-columns: 32px minmax(0, 1fr);
      gap: var(--uui-size-space-3);
    }
    .comment p {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    time {
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }
    .none {
      color: var(--uui-color-text-alt);
    }
    .compare > .refused {
      padding: 0 var(--uui-size-space-5) var(--uui-size-space-4);
    }
    .refused {
      color: var(--uui-color-danger-standalone);
    }
    @media (max-width: 1000px) {
      .tab {
        grid-template-columns: 1fr;
      }
    }
  `,
  ]
}

customElements.define('crombolo-history-tab', CromboloHistoryTabElement)
