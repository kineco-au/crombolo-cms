/**
 * The History tab of a page or a Library item (story 592): its versions, the saves
 * cleanup removed and what was done without a version, newest first, in one language
 * or all; a version compared with the draft or another, word by word; and restoring it
 * as the draft, whole, in one language, or the properties ticked. The workings are in
 * `history-model.js`.
 */
import { UMB_DOCUMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/document'
import { UMB_ELEMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/element'
import { UmbElementMixin } from '@umbraco-cms/backoffice/element-api'
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { ask } from './ask.js'
import { compareVersions, itemHistory, restorePlan, restoreVersion } from './history-client.js'
import {
  compareGroups,
  languageName,
  pendingChanges,
  restoreBody,
  restoreNotes,
  timeline,
} from './history-model.js'

const PAGE = 50

export default class CromboloHistoryTabElement extends UmbElementMixin(LitElement) {
  static properties = {
    _key: { state: true },
    _history: { state: true },
    _show: { state: true },
    _picked: { state: true },
    _against: { state: true },
    _compared: { state: true },
    _ticked: { state: true },
    _message: { state: true },
    _busy: { state: true },
    _take: { state: true },
  }

  #workspace
  #started = false
  #asked = 0
  #compares = 0

  constructor() {
    super()
    this._show = 'all'
    this._ticked = []
    this._take = PAGE
    for (const token of [UMB_DOCUMENT_WORKSPACE_CONTEXT, UMB_ELEMENT_WORKSPACE_CONTEXT])
      this.consumeContext(token, (context) => {
        if (!context) return
        this.#workspace = context
        this.observe(context.unique, (unique) => {
          if (!unique || unique === this._key) return
          this._key = unique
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

  async #load() {
    const asked = ++this.#asked
    const answer = await itemHistory(this._key, this._show, 0, this._take)
    if (asked !== this.#asked) return
    if (!answer.ok) {
      this._message = answer.message
      return
    }
    this._message = undefined
    this._history = answer
    if (!answer.varies) this._show = 'all'
    const versions = answer.versions
    const still = versions.find((v) => v.id === this._picked)
    this._picked = (still ?? versions.find((v) => !v.draft) ?? versions[0])?.id
    this._against = undefined
    await this.#compare()
  }

  async #compare() {
    const asked = ++this.#compares
    this._ticked = []
    this._compared = undefined
    const picked = this.#pickedVersion()
    if (!picked || (picked.draft && !this._against)) return
    const answer = await compareVersions(this._key, picked.id, this._against, this._show)
    if (asked !== this.#compares) return
    if (answer.ok) this._compared = answer
    else this._message = answer.message
  }

  #pickedVersion() {
    return this._history?.versions.find((v) => v.id === this._picked)
  }

  #pick(id) {
    if (id === this._picked) return
    this._picked = id
    this._against = undefined
    this.#compare()
  }

  #showLanguage(event) {
    this.#started = true
    this._show = event.target.value
    this._picked = undefined
    this.#load()
  }

  #tick(id, on) {
    this._ticked = on ? [...this._ticked, id] : this._ticked.filter((t) => t !== id)
  }

  async #restore(scope) {
    const history = this._history
    const version = this.#pickedVersion()
    if (!history || !version) return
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
    const when = new Date(version.date).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    })
    this._busy = true
    const plan = await restorePlan(version.id, body)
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
        headline: `Restore ${what} from ${when} as draft?`,
        content: html`${
          pending.length > 0
            ? html`<p>There are changes that aren't published: ${lines}. Restoring replaces them; they stay in the history. Nothing is published.</p>`
            : nothing
        }${notes.map((note) => html`<p>${note}</p>`)}`,
        confirmLabel: pending.length > 0 ? 'Replace draft and restore' : 'Restore',
        color: 'positive',
      })
      if (!go) return
    }
    this._busy = true
    const answer = await restoreVersion(version.id, body)
    this._busy = false
    if (!answer.ok) {
      this._message = answer.message
      return
    }
    this._message = undefined
    await this.#workspace?.reload?.()
    this._picked = undefined
    await this.#load()
  }

  render() {
    if (this._message && !this._history) return html`<uui-box><p>${this._message}</p></uui-box>`
    const history = this._history
    if (!history) return html`<uui-loader-bar></uui-loader-bar>`
    const entries = timeline(history, this._show)
    return html`<div class="tab">
      <section class="list" aria-label="Versions">
        ${history.varies ? this.#languagePicker(history) : nothing}
        ${
          entries.length === 0
            ? html`<p class="none">No changes${this._show === 'all' ? '' : ` in ${this.#showName()}`}.</p>`
            : html`<ol>${entries.map((e) => this.#entry(e))}</ol>`
        }
        ${
          history.total > this._take
            ? html`<uui-button
              look="secondary"
              label="Show older"
              @click=${() => {
                this._take += PAGE
                this.#load()
              }}
            ></uui-button>`
            : nothing
        }
      </section>
      <section class="compare" aria-label="Compare">${this.#comparePanel(history)}</section>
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

  #entry(e) {
    const changes = e.changes?.length
      ? html`${e.changes.map(
          (c) =>
            html`<span class="changes">${c.language ? html`<b>${c.language}:</b> ` : nothing}${c.names}</span>`,
        )}`
      : nothing
    if (e.type === 'event')
      return html`<li class="event">
        <uui-icon name="icon-time"></uui-icon>
        <span><b>${e.text}</b>${e.detail ? ` · ${e.detail}` : ''}<br />${e.when} · ${e.who}</span>
      </li>`
    if (e.type === 'record')
      return html`<li class="record"><span>${e.when} · ${e.who}</span>${changes}</li>`
    const selected = e.id === this._picked
    return html`<li>
      <button
        type="button"
        class="version ${selected ? 'selected' : ''}"
        aria-pressed=${selected}
        @click=${() => this.#pick(e.id)}
      >
        <span class="when">${e.when}</span>
        <span>${e.kind} by ${e.who}</span>
        <span class="tags"
          >${e.draft ? html`<uui-tag look="secondary">Draft</uui-tag>` : nothing}
          ${e.live ? html`<uui-tag color="positive">${e.live}</uui-tag>` : nothing}</span
        >
        ${changes}
      </button>
    </li>`
  }

  #sides({ from, to }) {
    return [from, to].map(
      (side) => html`<td>${side.map((s) => html`<span class=${s.k}>${s.t}</span>`)}</td>`,
    )
  }

  #comparePanel(history) {
    const version = this.#pickedVersion()
    if (!version) return nothing
    const others = history.versions.filter((v) => v.id !== version.id && !v.draft)
    const when = (v) =>
      new Date(v.date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    const against = this._against ? history.versions.find((v) => v.id === this._against) : undefined
    const groups = this._compared ? compareGroups(this._compared, history.languages) : []
    const oneLanguage = history.varies && this._show !== 'all' && this._show !== 'shared'
    return html`<div class="head">
        <b>${when(version)}</b>
        <span>compared with</span>
        <uui-select
          label="Compare with"
          .options=${[
            { name: 'The draft', value: '', selected: !this._against },
            ...others.map((v) => ({
              name: when(v),
              value: v.id,
              selected: v.id === this._against,
            })),
          ]}
          @change=${(event) => {
            this._against = event.target.value || undefined
            this.#compare()
          }}
        ></uui-select>
      </div>
      ${this._message ? html`<p class="refused" role="alert">${this._message}</p>` : nothing}
      ${version.draft && !this._against ? html`<p class="none">This is the draft.</p>` : nothing}
      ${this._compared && groups.length === 0 ? html`<p class="none">No differences.</p>` : nothing}
      ${groups.map(
        (g) => html`<h3>${history.varies ? g.name : nothing}</h3>
          <table>
            <thead>
              <tr>
                <th scope="col">Property</th>
                <th scope="col">${when(version)}</th>
                <th scope="col">${against ? when(against) : 'The draft'}</th>
              </tr>
            </thead>
            <tbody>
              ${g.rows.map(
                (r) => html`<tr>
                  <th scope="row">
                    ${
                      r.removed
                        ? html`${r.name}<br /><small>No longer on the page</small>`
                        : html`<uui-checkbox
                            label=${r.name}
                            ?checked=${this._ticked.includes(r.id)}
                            ?disabled=${Boolean(this._against)}
                            @change=${(event) => this.#tick(r.id, event.target.checked)}
                            >${r.name}</uui-checkbox
                          >`
                    }
                  </th>
                  ${r.blocks ? html`<td></td><td></td>` : this.#sides(r)}
                </tr>
                ${(r.blocks ?? []).map(
                  (b) => html`<tr class="block">
                    <th scope="row">${b.name}<br /><small>${b.state}</small></th>
                    ${this.#sides(b)}
                  </tr>`,
                )}`,
              )}
            </tbody>
          </table>`,
      )}
      ${
        version.draft || this._against
          ? nothing
          : html`<div class="actions">
            <uui-button
              look="secondary"
              ?disabled=${this._ticked.length === 0 || this._busy}
              label=${this._ticked.length ? `Restore ${this._ticked.length} ticked as draft` : 'Restore ticked as draft'}
              @click=${() => this.#restore('ticked')}
            ></uui-button>
            ${
              oneLanguage
                ? html`<uui-button
                  look="primary"
                  ?disabled=${this._busy}
                  label=${`Restore ${this.#showName()} as draft`}
                  @click=${() => this.#restore('language')}
                ></uui-button>`
                : nothing
            }
            ${
              this._show === 'all'
                ? html`<uui-button
                  look="primary"
                  ?disabled=${this._busy}
                  label=${history.varies ? 'Restore all languages as draft' : 'Restore as draft'}
                  @click=${() => this.#restore('all')}
                ></uui-button>`
                : nothing
            }
          </div>`
      }`
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-layout-1);
    }
    .tab {
      display: grid;
      grid-template-columns: minmax(280px, 1fr) 2fr;
      gap: var(--uui-size-layout-1);
      align-items: start;
    }
    .list,
    .compare {
      background: var(--uui-color-surface);
      border-radius: var(--uui-border-radius);
      padding: var(--uui-size-space-5);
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
    .version {
      all: unset;
      box-sizing: border-box;
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 2px;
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
    .when {
      font-weight: 700;
    }
    .tags {
      display: flex;
      gap: var(--uui-size-space-2);
    }
    .changes,
    .record,
    .event {
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }
    .record,
    .event {
      padding: var(--uui-size-space-2) var(--uui-size-space-3);
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .event {
      flex-direction: row;
      gap: var(--uui-size-space-3);
    }
    .head {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3);
      flex-wrap: wrap;
    }
    h3 {
      margin: var(--uui-size-space-5) 0 var(--uui-size-space-2);
      font-size: var(--uui-type-default-size);
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th,
    td {
      text-align: left;
      vertical-align: top;
      padding: var(--uui-size-space-3);
      border-bottom: 1px solid var(--uui-color-divider);
      overflow-wrap: anywhere;
      white-space: pre-wrap;
    }
    .block th {
      padding-left: var(--uui-size-space-6);
      font-weight: normal;
    }
    .del {
      background: #fde7d3;
      color: #7c2d12;
      text-decoration: line-through;
    }
    .add {
      background: #dbeafe;
      color: #1e3a8a;
      text-decoration: underline;
      text-decoration-thickness: 2px;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: var(--uui-size-space-3);
      margin-top: var(--uui-size-space-5);
    }
    .none {
      color: var(--uui-color-text-alt);
    }
    .refused {
      color: var(--uui-color-danger);
    }
    @media (max-width: 1000px) {
      .tab {
        grid-template-columns: 1fr;
      }
    }
  `
}

customElements.define('crombolo-history-tab', CromboloHistoryTabElement)
