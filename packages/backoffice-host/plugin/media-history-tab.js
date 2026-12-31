/**
 * The History tab of a media item (story 846): its versions, newest first, five a page, in one
 * language or all, each with its picture; the one chosen beside the current one; and deleting
 * it for good. Restoring it is in the bar at the foot (`history-bar.js`). The workings are in
 * `media-history-model.js`.
 */
import { UmbElementMixin } from '@umbraco-cms/backoffice/element-api'
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UMB_MEDIA_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/media'
import { ask } from './ask.js'
import { comparisonStyles, comparisonTables } from './comparison.js'
import { actionElement } from './dialog-actions.js'
import { pageDialog } from './dialog-styles.js'
import { hideBar, showBar } from './history-bar.js'
import { mediaVersions } from './history-client.js'
import { languageName, PAGE_SIZE } from './history-model.js'
import { historyPages } from './history-pages.js'
import {
  fileFates,
  firstVersion,
  mediaEntries,
  mediaGroups,
  mediaRestoreActions,
  mediaRestoreNotes,
  pictureOf,
} from './media-history-model.js'
import { personOf } from './person.js'
import { changeAddress } from './workspaces-state.js'

/** Asks before deleting a version for good; answers whether it went. */
function askDelete(key, entry, files) {
  return new Promise((resolve) => {
    let gone = false
    const problem = document.createElement('p')
    problem.setAttribute('role', 'alert')
    problem.hidden = true
    const rows = fileFates(files).map((file) => {
      const row = document.createElement('div')
      row.className = 'file'
      const src = pictureOf(file, 192)
      if (src) {
        const image = document.createElement('img')
        image.src = src
        image.alt = ''
        row.append(image)
      }
      const said = document.createElement('span')
      said.textContent = file.text
      row.append(said)
      return row
    })
    const button = actionElement({
      kind: 'danger',
      label: 'Delete',
      onClick: async () => {
        button.setAttribute('disabled', '')
        problem.hidden = true
        const answer = await mediaVersions.remove(key, entry.id)
        if (answer.ok) {
          gone = true
          box.close()
          return
        }
        problem.textContent = answer.message
        problem.hidden = false
        button.removeAttribute('disabled')
      },
    })
    button.setAttribute('look', 'primary')
    const box = pageDialog(
      `Delete the version of ${entry.when}?`,
      [...rows, problem, button],
      'crombolo-media-version-dialog',
      'Cancel',
    )
    box.addEventListener('close', () => resolve(gone))
  })
}

export default class CromboloMediaHistoryTabElement extends UmbElementMixin(LitElement) {
  static properties = {
    _key: { state: true },
    _history: { state: true },
    _entries: { state: true },
    _show: { state: true },
    _page: { state: true },
    _picked: { state: true },
    _compared: { state: true },
    _message: { state: true },
    _busy: { state: true },
    _unshown: { state: true },
  }

  #workspace
  #started = false
  #asked = 0
  #compares = 0

  constructor() {
    super()
    this._show = 'all'
    this._page = 0
    this._entries = []
    // Pictures this address does not serve: a workspace's own are served on its site alone.
    this._unshown = new Set()
    this.consumeContext(UMB_MEDIA_WORKSPACE_CONTEXT, (context) => {
      if (!context) return
      this.#workspace = context
      this.observe(context.unique, (unique) => {
        if (!unique || unique === this._key) return
        this._key = unique
        this._history = undefined
        this._entries = []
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
    const actions = mediaRestoreActions(this.#pickedEntry(), {
      show: this._show,
      varies: this._history?.varies,
      languages: this._history?.languages ?? [],
      may: this._history?.may.restore,
      busy: this._busy,
    }).map(({ scope, ...action }) => ({ ...action, run: () => this.#restore(scope) }))
    showBar(this, this._key, actions)
  }

  async #load() {
    const asked = ++this.#asked
    const answer = await mediaVersions.history(this._key, this._show)
    if (asked !== this.#asked) return
    if (!answer.ok) {
      this._message = answer.message
      return
    }
    if (!answer.varies) this._show = 'all'
    this._history = answer
    this._entries = mediaEntries(answer)
    this._page = Math.min(this._page, Math.max(0, Math.ceil(this._entries.length / PAGE_SIZE) - 1))
    this._picked = (this.#pickedEntry() ?? firstVersion(this._entries))?.id
    await this.#compare()
  }

  async #compare() {
    const asked = ++this.#compares
    this._compared = undefined
    this._message = undefined
    const picked = this.#pickedEntry()
    if (!picked || picked.current) return
    const answer = await mediaVersions.compare(this._key, picked.id, this._show)
    if (asked !== this.#compares) return
    if (answer.ok) this._compared = answer
    else this._message = answer.message
  }

  #pickedEntry() {
    return this._picked && this._entries.find((e) => e.id === this._picked)
  }

  #pick(id) {
    if (id === this._picked) return
    this._picked = id
    this.#compare()
  }

  #showLanguage(event) {
    this.#started = true
    this._show = event.target.value
    this._picked = undefined
    this._page = 0
    this.#load()
  }

  async #restore(scope) {
    const { languages } = this._history
    const entry = this.#pickedEntry()
    if (!entry) return
    const cultures = scope === 'language' ? [this._show] : []
    this._busy = true
    const plan = await mediaVersions.plan(this._key, entry.id, cultures)
    this._busy = false
    if (!plan.ok) {
      this._message = plan.message
      return
    }
    const notes = mediaRestoreNotes(plan, languages, entry)
    if (notes.length > 0) {
      const go = await ask(this, {
        headline: `Restore the version of ${entry.when}?`,
        content: html`${notes.map((note) => html`<p>${note}</p>`)}`,
        confirmLabel: 'Restore',
        color: 'positive',
      })
      if (!go) return
    }
    this._busy = true
    const answer = await mediaVersions.restore(this._key, entry.id, cultures)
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

  async #delete() {
    const entry = this.#pickedEntry()
    if (!entry) return
    const found = await mediaVersions.version(this._key, entry.id)
    if (!found.ok) {
      this._message = found.message
      return
    }
    if (!(await askDelete(this._key, entry, found.files))) return
    this._picked = undefined
    await this.#load()
  }

  render() {
    const history = this._history
    if (this._message && !history) return html`<uui-box><p>${this._message}</p></uui-box>`
    if (!history) return html`<uui-loader-bar></uui-loader-bar>`
    const from = this._page * PAGE_SIZE
    return html`<div class="tab">
      <section class="list" aria-label="Versions">
        ${history.varies ? this.#languagePicker(history) : nothing}
        ${
          this._entries.length === 0
            ? html`<p class="none">No changes${this._show === 'all' ? '' : ` in ${languageName(history.languages, this._show)}`}.</p>`
            : html`<ol>${this._entries.slice(from, from + PAGE_SIZE).map((e) => this.#entry(e))}</ol>`
        }
        ${historyPages(this._entries.length, this._page, (page) => {
          this._page = page
        })}
      </section>
      ${this.#panel(history)}
    </div>`
  }

  #languagePicker(history) {
    return html`<label class="show"
      >Show
      <uui-select
        label="Show"
        .options=${[
          { name: 'All languages', value: 'all', selected: this._show === 'all' },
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

  #picture(file, width) {
    const src = pictureOf(file, width)
    if (src && !this._unshown.has(src))
      return html`<img
        src=${src}
        alt=""
        loading="lazy"
        @error=${() => {
          this._unshown = new Set([...this._unshown, src])
        }}
      />`
    return html`<span class="no-picture"
      ><uui-icon name=${!file?.kept ? 'icon-block' : src ? 'icon-picture' : 'icon-document'}></uui-icon
    ></span>`
  }

  #entry(e) {
    const changes = e.changes.map(
      (c) =>
        html`<span class="changes">${c.language && this._show === 'all' ? html`<b>${c.language}:</b> ` : nothing}${c.names}</span>`,
    )
    if (!e.id)
      return html`<li class="record"><span>${e.when} · ${e.by ? personOf(e.by) : e.who}</span>${changes}</li>`
    const selected = e.id === this._picked
    return html`<li>
      <button
        type="button"
        class="version ${selected ? 'selected' : ''}"
        aria-pressed=${selected}
        @click=${() => this.#pick(e.id)}
      >
        <span class="thumb">${e.thumb ? this.#picture(e.thumb, 112) : nothing}</span>
        <span class="words">
          <span class="title">${e.when}</span>
          <span class="line">${e.by ? personOf(e.by) : e.who}</span>
          ${
            e.current || e.gone || e.where
              ? html`<span class="tags"
                  >${e.where ? html`<uui-tag look="secondary">${e.where}</uui-tag>` : nothing}
                  ${e.current ? html`<uui-tag color="positive">Current</uui-tag>` : nothing}
                  ${e.gone ? html`<uui-tag look="secondary">File no longer kept</uui-tag>` : nothing}</span
                >`
              : nothing
          }
          ${changes}
        </span>
      </button>
      ${e.change ? html`<a class="to-change" href=${changeAddress(e.change)}>See the change</a>` : nothing}
    </li>`
  }

  #panel(history) {
    const picked = this.#pickedEntry()
    if (!picked) return nothing
    const groups = this._compared ? mediaGroups(this._compared, history.languages) : []
    return html`<section class="compare" aria-label="Compare">
      <header>
        <div>
          <h2>${picked.when}</h2>
          <span class="line">${picked.by ? personOf(picked.by) : picked.who}</span>
        </div>
        ${
          history.may.delete && !picked.current
            ? html`<uui-button
                look="outline"
                color="danger"
                label="Delete this version"
                @click=${this.#delete}
              ></uui-button>`
            : nothing
        }
      </header>
      ${this._message ? html`<p class="refused" role="alert">${this._message}</p>` : nothing}
      ${
        picked.current
          ? html`<div class="pictures">
              ${picked.files.map(
                (file) => html`<figure>
                  ${this.#picture(file, 440)}
                  <figcaption>${file.name}</figcaption>
                </figure>`,
              )}
            </div>`
          : nothing
      }
      ${this._compared && groups.length === 0 ? html`<p class="none">No differences.</p>` : nothing}
      ${comparisonTables(groups, {
        before: picked.when,
        after: 'Current',
        varies: history.varies && this._show === 'all',
        removed: 'No longer on the item',
        above: (row, side) => (row.files?.[side] ? this.#picture(row.files[side], 440) : undefined),
      })}
    </section>`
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
        grid-template-columns: 330px minmax(0, 1fr);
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
      .compare {
        padding: var(--uui-size-space-5);
      }
      header {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: start;
        gap: var(--uui-size-space-4);
        margin-bottom: var(--uui-size-space-4);
      }
      h2,
      p {
        margin: 0;
      }
      h2 {
        font-size: var(--uui-type-h5-size);
      }
      .show {
        display: flex;
        align-items: center;
        gap: var(--uui-size-space-3);
        padding: var(--uui-size-space-4);
        font-weight: 700;
      }
      .show uui-select {
        flex: 1;
        min-width: 0;
      }
      ol {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .show + ol,
      li + li {
        border-top: 1px solid var(--uui-color-divider);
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
        display: flex;
        gap: var(--uui-size-space-4);
        padding: var(--uui-size-space-4);
        cursor: pointer;
      }
      .version:hover {
        background: var(--uui-color-surface-emphasis);
      }
      .version:focus-visible {
        outline: 2px solid var(--uui-color-focus);
        outline-offset: -2px;
      }
      .version.selected {
        background: color-mix(in srgb, var(--uui-color-selected) 12%, var(--uui-color-surface));
      }
      .thumb {
        flex: none;
        width: 56px;
        height: 56px;
      }
      .thumb img,
      .thumb .no-picture {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      img,
      .no-picture {
        display: block;
        border-radius: var(--uui-border-radius);
      }
      .no-picture {
        display: grid;
        place-items: center;
        background: var(--uui-color-divider);
        color: var(--uui-color-text);
      }
      .words {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .title {
        font-weight: 700;
      }
      .tags {
        display: flex;
        flex-wrap: wrap;
        gap: var(--uui-size-space-2);
      }
      .line,
      .none,
      .record {
        color: var(--uui-color-text-alt);
      }
      .record {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: var(--uui-size-space-3) var(--uui-size-space-4);
        font-size: var(--uui-type-small-size);
      }
      .list > .none {
        padding: var(--uui-size-space-4);
      }
      table {
        table-layout: fixed;
      }
      thead th:first-child {
        width: 22%;
      }
      td img,
      td .no-picture,
      figure img,
      figure .no-picture {
        width: 100%;
        max-width: 440px;
        max-height: 320px;
        object-fit: contain;
        object-position: left top;
        margin-bottom: var(--uui-size-space-2);
      }
      td .no-picture,
      figure .no-picture {
        height: 140px;
      }
      .pictures {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
        gap: var(--uui-size-space-5);
      }
      figure {
        margin: 0;
      }
      .refused {
        margin-bottom: var(--uui-size-space-4);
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

customElements.define('crombolo-media-history-tab', CromboloMediaHistoryTabElement)
