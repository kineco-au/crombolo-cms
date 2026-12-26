/**
 * The sidebar at Workspaces: Main, set apart, then every workspace the person can see,
 * each name on its colour, a green dot by the one this tab is in, and the ones merged
 * lately below. A filter shows the person's own (Mine: theirs, or shared with them) or
 * All they can see, Mine at first, the choice kept in this browser; a box finds them by
 * any part of their name, and they are shown ten at a time, Main always first. Each has
 * a switch that moves this tab into it, off for the one the tab is in and for one the
 * person may only look at. Choosing a row shows that
 * workspace beside the list; the tab moves only when asked there. One opened any other way
 * turns the list to where it is.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { callerOf } from './api.js'
import { personOf } from './person.js'
import { switchWorkspace } from './workspace-choosing.js'
import {
  colourOf,
  inkOn,
  listedRows,
  MERGED_DAYS,
  mergedWithin,
  pageOf,
  placeOf,
  workspaceRows,
  workspacesApi,
} from './workspace-client.js'
import { goLiveTagged } from './workspace-go-live.js'
import { here, newWorkspace } from './workspace-switch.js'
import {
  chosenChange,
  chosenView,
  chosenWorkspace,
  showMerged,
  showWorkspace,
  watchWorkspaces,
} from './workspaces-state.js'

const FILTER_KEY = 'crombolo.workspaces.filter'
const MERGED_DAYS_KEY = 'crombolo.workspaces.mergedDays'
const MERGED_OPEN_KEY = 'crombolo.workspaces.mergedOpen'

/** A choice this browser kept, if it is one of `allowed`; else `fallback`. */
const remembered = (key, allowed, fallback) => {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null')
    return allowed.includes(value) ? value : fallback
  } catch {
    return fallback
  }
}

/** The list's filter as this browser last left it: Mine unless All was chosen. */
const readFilter = () => {
  try {
    return localStorage.getItem(FILTER_KEY) === 'all' ? 'all' : 'mine'
  } catch {
    return 'mine'
  }
}

const day = (iso) => {
  const at = new Date(iso)
  return Number.isNaN(at.getTime()) ? '' : at.toLocaleDateString()
}

const readChanges = callerOf('changes', { headers: { accept: undefined }, strict: true })

export default class CromboloWorkspacesListElement extends UmbLitElement {
  static properties = {
    _ready: { state: true },
    _chosen: { state: true },
    _filter: { state: true },
    _query: { state: true },
    _page: { state: true },
    _mergedDays: { state: true },
    _mergedOpen: { state: true },
  }

  #mine = { enabled: false }
  #workspaces = []
  #merged = []
  #stop
  #opened
  #toPlace = false

  constructor() {
    super()
    this._ready = false
    this._chosen = chosenWorkspace()
    this._filter = readFilter()
    this._query = ''
    this._page = 1
    this._mergedDays = remembered(MERGED_DAYS_KEY, MERGED_DAYS, MERGED_DAYS[0])
    this._mergedOpen = remembered(MERGED_OPEN_KEY, [true, false], true)
  }

  #remember(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {}
  }

  #setFilter(filter) {
    this._filter = filter
    this._page = 1
    try {
      localStorage.setItem(FILTER_KEY, filter)
    } catch {}
  }

  async connectedCallback() {
    super.connectedCallback()
    this.#stop = watchWorkspaces(async (what) => {
      if (what === 'changed') await this.#list()
      this._chosen = chosenWorkspace()
      this.#follow()
      this.requestUpdate()
    })
    this.#mine = await workspacesApi.mine().catch(() => this.#mine)
    if (this.#mine.enabled) {
      await this.#list()
      if (chosenWorkspace() === undefined && !(chosenView() === 'published' && chosenChange()))
        showWorkspace(here()?.key ?? 'main', 'info', true)
      this.#follow()
      this.#merged = await this.#mergedLately()
    }
    this._ready = true
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stop?.()
  }

  async #list() {
    this.#workspaces = (await workspacesApi.list().catch(() => ({ items: [] }))).items ?? []
  }

  /**
   * Turns the list to a workspace newly opened, once: one it does not hold yet when it does.
   * All is not kept as the person's choice.
   */
  #follow() {
    const key = chosenWorkspace()
    if (key !== this.#opened) {
      this.#opened = key
      this.#toPlace = true
    }
    if (!this.#toPlace) return
    const place = placeOf(key, {
      current: here(),
      workspaces: this.#workspaces,
      filter: this._filter,
      query: this._query,
    })
    if (!place) return
    this.#toPlace = false
    this._filter = place.filter
    this._query = place.query
    this._page = place.page
  }

  /** Shows a row's workspace, the list staying where it is. */
  #pick(key) {
    this.#opened = key
    this.#toPlace = false
    showWorkspace(key)
  }

  /** The latest changes, from which the Merged section picks the merges within its days. */
  async #mergedLately() {
    const changes = await readChanges('?take=200').then(
      (body) => body.items ?? [],
      () => [],
    )
    return changes.filter((c) => c.kind === 'published-workspace')
  }

  /** Moves this tab into a workspace, or Main, and shows the screen there again. */
  #switchTo(row) {
    switchWorkspace(row.key).catch(() => {})
  }

  #row(row) {
    const workspace = this.#workspaces.find((w) => w.key === row.key)
    const mayEnter = row.key === 'main' || workspace?.member === true
    const why = row.here
      ? 'This tab is in it'
      : mayEnter
        ? `Switch to ${row.name}`
        : 'You may look at it, not work in it'
    return html`<div
      class=${row.startsColour ? 'row colour-start' : 'row'}
      aria-current=${row.key === this._chosen ? 'true' : 'false'}
    >
      <button type="button" class="pick" @click=${() => this.#pick(row.key)}>
        <span
          class=${row.here ? 'here' : 'there'}
          role=${row.here ? 'img' : nothing}
          aria-label=${row.here ? 'You are here' : nothing}
          title=${row.here ? 'You are here' : nothing}
        ></span>
        <span class="name">
          ${
            row.key === 'main'
              ? row.name
              : html`<span
                  class="label"
                  style=${`background:${colourOf(row.key)};color:${inkOn(colourOf(row.key))}`}
                  >${row.name}</span
                >`
          }
        </span>
        ${
          row.who
            ? html`<span class="note about">${personOf(row.who, row.about && ` · ${row.about}`)}</span>`
            : row.about
              ? html`<span class="note about">${row.about}</span>`
              : nothing
        }
        ${row.goLive ? goLiveTagged(row.goLive) : nothing}
        ${row.tag ? html`<uui-tag look="secondary" color=${row.tag.color}>${row.tag.says}</uui-tag>` : nothing}
        ${row.note ? html`<span class="note">${row.note}</span>` : nothing}
      </button>
      <button
        type="button"
        class="switch"
        aria-label=${`Switch to ${row.name}`}
        title=${why}
        ?disabled=${row.here || !mayEnter}
        @click=${() => this.#switchTo(row)}
      >
        <uui-icon name="icon-enter"></uui-icon>
      </button>
    </div>`
  }

  #mergedSection() {
    const merged = mergedWithin(this.#merged, this._mergedDays)
    return html`<div class="head merged">
        <button
          type="button"
          class="fold"
          aria-expanded=${this._mergedOpen ? 'true' : 'false'}
          aria-controls="merged-list"
          @click=${() => {
            this._mergedOpen = !this._mergedOpen
            this.#remember(MERGED_OPEN_KEY, this._mergedOpen)
          }}
        >
          <uui-symbol-expand .open=${this._mergedOpen}></uui-symbol-expand>
          <span>Published</span>
          <span class="count">${merged.length}</span>
        </button>
        <select
          aria-label="Published within"
          .value=${String(this._mergedDays)}
          @change=${(event) => {
            this._mergedDays = Number(event.currentTarget.value)
            this.#remember(MERGED_DAYS_KEY, this._mergedDays)
          }}
        >
          ${MERGED_DAYS.map(
            (days) =>
              html`<option value=${days} ?selected=${days === this._mergedDays}>Last ${days} days</option>`,
          )}
        </select>
      </div>
      ${
        this._mergedOpen
          ? html`<div id="merged-list" class="merged-list">
              ${
                merged.length === 0
                  ? html`<p class="none">No workspace was published in the last ${this._mergedDays} days.</p>`
                  : merged.map(
                      (c) =>
                        html`<button
                          type="button"
                          class="row gone"
                          aria-current=${chosenChange() === c.id ? 'true' : 'false'}
                          title="See what it published"
                          @click=${() => showMerged(c.id)}
                        >
                          <span class="dot" style=${c.workspaceKey ? `background:${colourOf(c.workspaceKey)}` : ''}></span>
                          <span class="name">${String(c.name ?? 'A workspace').replace(/^(?:Merged|Published)\s+/i, '')}</span>
                          <span class="note">${day(c.startedAt)}</span>
                        </button>`,
                    )
              }
            </div>`
          : nothing
      }`
  }

  render() {
    if (!this._ready || !this.#mine.enabled) return nothing
    const current = here()
    const [shared] = workspaceRows({ current, workspaces: [] })
    const rows = listedRows({
      current,
      workspaces: this.#workspaces,
      filter: this._filter,
      query: this._query,
    })
    const shown = pageOf(rows, this._page)
    return html`<nav aria-label="Workspaces">
      <div class="head">
        <span>Workspaces</span>
        <uui-button compact look="outline" label="New workspace" title="New workspace" @click=${() => newWorkspace()}>
          <uui-icon name="icon-add"></uui-icon>
        </uui-button>
      </div>
      ${this.#row(shared)}
      <hr class="apart" />
      <div class="filter" role="group" aria-label="Which workspaces">
        ${[
          ['mine', 'Mine'],
          ['all', 'All'],
        ].map(
          ([value, label]) =>
            html`<button
              type="button"
              aria-pressed=${this._filter === value ? 'true' : 'false'}
              @click=${() => this.#setFilter(value)}
            >${label}</button>`,
        )}
      </div>
      <input
        class="find"
        type="search"
        placeholder="Find a workspace"
        aria-label="Find a workspace by name"
        .value=${this._query}
        @input=${(event) => {
          this._query = event.currentTarget.value
          this._page = 1
        }}
      />
      ${
        shown.total === 0
          ? html`<p class="none">${this._query.trim() ? 'No workspace has that in its name.' : 'None yet.'}</p>`
          : shown.items.map((row) => this.#row(row))
      }
      ${
        shown.pages > 1
          ? html`<div class="pager" aria-label="Pages">
              <button
                type="button"
                aria-label="Previous page"
                ?disabled=${shown.page === 1}
                @click=${() => {
                  this._page = shown.page - 1
                }}
              >‹</button>
              <span>${shown.from}–${shown.to} of ${shown.total}</span>
              <button
                type="button"
                aria-label="Next page"
                ?disabled=${shown.page === shown.pages}
                @click=${() => {
                  this._page = shown.page + 1
                }}
              >›</button>
            </div>`
          : nothing
      }
      ${this.#mergedSection()}
    </nav>`
  }

  static styles = css`
    :host {
      display: block;
    }
    nav {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: var(--uui-size-space-5) var(--uui-size-space-3);
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 var(--uui-size-space-3) var(--uui-size-space-3);
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .filter {
      display: inline-flex;
      align-self: start;
      margin: 0 var(--uui-size-space-3) var(--uui-size-space-3);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      overflow: hidden;
    }
    .filter button {
      border: none;
      margin: 0;
      padding: var(--uui-size-space-1) var(--uui-size-space-4);
      background: var(--uui-color-surface);
      color: var(--uui-color-text);
      font: inherit;
      font-size: var(--uui-type-small-size);
      cursor: pointer;
    }
    .filter button[aria-pressed='true'] {
      background: var(--uui-color-selected);
      color: var(--uui-color-selected-contrast);
    }
    .find {
      margin: 0 var(--uui-size-space-3) var(--uui-size-space-3);
      padding: var(--uui-size-space-2) var(--uui-size-space-3);
      border: 1px solid var(--uui-color-border-standalone, var(--uui-color-border));
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      color: var(--uui-color-text);
      font: inherit;
    }
    .none {
      margin: 0 var(--uui-size-space-3);
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }
    .pager {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin: var(--uui-size-space-3) var(--uui-size-space-3) 0;
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }
    .pager button {
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      color: var(--uui-color-text);
      font: inherit;
      line-height: 1;
      padding: 4px 10px;
      cursor: pointer;
    }
    .pager button:disabled {
      opacity: 0.4;
      cursor: default;
    }
    .head.merged {
      gap: var(--uui-size-space-2);
      margin-top: var(--uui-size-space-5);
    }
    .fold {
      display: inline-flex;
      align-items: center;
      gap: var(--uui-size-space-2);
      border: none;
      background: none;
      padding: 0;
      font: inherit;
      color: inherit;
      text-transform: inherit;
      letter-spacing: inherit;
      cursor: pointer;
    }
    .fold uui-symbol-expand {
      font-size: 10px;
    }
    .count {
      padding: 0 6px;
      border-radius: 8px;
      background: var(--uui-color-surface-alt);
      font-weight: 400;
    }
    .head.merged select {
      font: inherit;
      font-size: var(--uui-type-small-size);
      text-transform: none;
      letter-spacing: normal;
      font-weight: 400;
      color: var(--uui-color-text);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      padding: 1px 4px;
    }
    .merged-list {
      display: flex;
      flex-direction: column;
      gap: 2px;
      max-height: 40vh;
      overflow-y: auto;
    }
    .row {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-3);
      border: none;
      border-radius: var(--uui-border-radius);
      background: none;
      font: inherit;
      color: inherit;
      text-align: left;
      cursor: pointer;
    }
    .row:hover {
      background: var(--uui-color-surface-emphasis);
    }
    .row[aria-current='true'] {
      background: var(--crombolo-terracotta-tint, var(--uui-color-surface-alt));
      font-weight: 700;
    }
    .row.colour-start {
      margin-top: var(--uui-size-space-3);
    }
    .row:has(> .pick) {
      gap: var(--uui-size-space-1);
      padding: 0 var(--uui-size-space-1) 0 0;
      cursor: default;
    }
    /* One sent has a second line: whose it is and how much it changes, and its tag. */
    .pick:has(> .about) {
      flex-wrap: wrap;
      row-gap: 2px;
    }
    .pick:has(> .about) .name {
      flex-basis: calc(100% - 24px);
    }
    .about {
      flex: 1;
      min-width: 0;
      margin-left: 20px;
    }
    .pick {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-3);
      border: none;
      background: none;
      font: inherit;
      color: inherit;
      text-align: left;
      cursor: pointer;
    }
    .switch {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      border: 1px solid transparent;
      border-radius: var(--uui-border-radius);
      background: none;
      color: var(--uui-color-interactive, var(--uui-color-text));
      cursor: pointer;
    }
    .switch:hover:not(:disabled) {
      border-color: var(--uui-color-border);
      background: var(--uui-color-surface);
    }
    .switch:disabled {
      opacity: 0.35;
      cursor: default;
    }
    .row.gone {
      color: var(--uui-color-text-alt);
    }
    .name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .dot {
      flex: none;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      border: 1px solid var(--uui-color-border-emphasis, var(--uui-color-border));
      box-sizing: border-box;
    }
    .here,
    .there {
      flex: none;
      width: 8px;
      height: 8px;
      border-radius: 50%;
    }
    .here {
      background: var(--uui-color-positive, #2e7d32);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--uui-color-positive, #2e7d32) 25%, transparent);
    }
    .label {
      display: inline-block;
      max-width: 100%;
      padding: 1px var(--uui-size-space-3);
      border-radius: var(--uui-border-radius);
      overflow: hidden;
      text-overflow: ellipsis;
      vertical-align: middle;
    }
    .apart {
      width: 100%;
      margin: var(--uui-size-space-3) 0;
      border: none;
      border-top: 1px solid var(--uui-color-border);
    }
    .note {
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
      font-weight: 400;
    }
  `
}

customElements.define('crombolo-workspaces-list', CromboloWorkspacesListElement)
